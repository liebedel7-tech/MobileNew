import { MeterRecognitionEngine } from './meterRecognitionEngine';
import { universalApiFetch } from './apiConfig';
import { formatOdometerReading } from '../constants/routes';
import {
  VisionAnalysisService,
  DetectedObjectBox,
  ImageQualityReport,
  extractNumericTokensFromText,
} from './visionAnalysisService';
import { RealTimeScanner } from './realTimeScanner';

export interface OCRResult {
  success: boolean;
  status:
    | 'SUCCESS'
    | 'REJECTED_NO_5_DIGITS'
    | 'REJECTED_INVALID_READING'
    | 'REJECTED_AMBIGUOUS_MULTIPLE'
    | 'REJECTED_BLURRY'
    | 'FAIL_SAFE_MANUAL_REQUIRED';
  readingValue: number;
  odometerFormatted: string;
  confidence: number;
  digits: string[];
  meterSerialDetected?: string;
  meterCondition?: string;
  potentialLeak?: boolean;
  notes?: string;
  source: string;
  message?: string;
  detectedObjects?: DetectedObjectBox[];
  qualityReport?: ImageQualityReport | null;
}

export interface TagOCRResult {
  success: boolean;
  tagDetected?: string;
  entitiesDetected?: string[];
  confidence: number;
  message?: string;
  notes?: string;
  source?: string;
  detectedObjects?: DetectedObjectBox[];
  qualityReport?: ImageQualityReport | null;
}

export interface UniversalNumberItem {
  value: string;
  label: string;
  context?: string;
}

export interface UniversalOCRResult {
  success: boolean;
  subjectType: 'water_meter' | 'document' | 'receipt' | 'label' | 'physical_object';
  primaryNumber: string | null;
  numbersDetected: UniversalNumberItem[];
  fullText: string;
  detectedObjects: DetectedObjectBox[];
  qualityReport: ImageQualityReport | null;
  confidence: number;
  notes?: string;
  message: string;
  source: string;
}

export class OCRService {
  /**
   * Captures an image snapshot from an HTML5 video stream and returns base64 data URL
   */
  static captureFrameFromVideo(videoElement: HTMLVideoElement): string {
    const canvas = document.createElement('canvas');
    canvas.width = videoElement.videoWidth || 1280;
    canvas.height = videoElement.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(videoElement, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.9);
    }
    return '';
  }

  /**
   * Client-side fallback analyzer using browser native TextDetector if available
   */
  private static async clientDetectDigits(imageBase64: string, previousReading: number = 0): Promise<number | null> {
    if (typeof window === 'undefined' || !(window as any).TextDetector) return null;
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = async () => {
        try {
          const detector = new (window as any).TextDetector();
          const detected = await detector.detect(img);
          if (detected && detected.length > 0) {
            for (const item of detected) {
              const raw = (item.rawValue || '').trim();
              if (/[a-zA-Z#$\-_/\\~`!@%^&*+=()[\]{}|:;"'<>,.?]/.test(raw)) continue;
              const digits = raw.replace(/\s+/g, '');
              if (/^\d{5}$/.test(digits)) {
                const val = parseInt(digits, 10);
                if (!isNaN(val) && (previousReading === 0 || val >= previousReading || (previousReading >= 90000 && val < 10000))) {
                  resolve(val);
                  return;
                }
              }
            }
          }
        } catch {}
        resolve(null);
      };
      img.onerror = () => resolve(null);
      img.src = imageBase64;
    });
  }

  /**
   * Identifies the physical meter Tag Number / Serial Number and all visible entities from camera photo
   */
  static async analyzeTagPhoto(imageBase64: string): Promise<TagOCRResult> {
    const cvPromise = VisionAnalysisService.analyzeDataUrl(imageBase64, 'tag').catch(() => null);
    const isOffline =
      (typeof navigator !== 'undefined' && !navigator.onLine) ||
      (typeof window !== 'undefined' && window.localStorage?.getItem('twd_simulated_offline') === 'true');

    if (!isOffline) {
      try {
        const response = await universalApiFetch('/api/ocr/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64,
            mode: 'tag',
          }),
        });

        if (response.ok) {
          const data = await response.json().catch(() => ({}));
          const cv = await cvPromise;
          if (data && data.success && data.tagDetected && !data.isOfflineFallback) {
            const tag = String(data.tagDetected).trim();
            const entities: string[] =
              Array.isArray(data.entitiesDetected) && data.entitiesDetected.length > 0
                ? data.entitiesDetected
                : [tag];
            const boxes: DetectedObjectBox[] =
              Array.isArray(data.detectedObjects) && data.detectedObjects.length > 0
                ? data.detectedObjects
                : cv?.objects || [];

            return {
              success: true,
              tagDetected: tag,
              entitiesDetected: entities,
              detectedObjects: boxes,
              qualityReport: cv?.quality || null,
              confidence: data.confidence || 0.95,
              message: `Identified Meter Tag: ${tag}`,
              notes: data.notes || 'Identified from meter badge.',
              source: data.source || 'server_ocr',
            };
          }
        }
      } catch (err) {
        console.warn('Tag recognition error:', err);
      }
    }

    // On-device fallback (TextDetector + Tesseract + CV boundaries)
    const [cv, localOcr] = await Promise.all([
      cvPromise,
      RealTimeScanner.recognizeDataUrl(imageBase64).catch(() => null),
    ]);
    const combinedTokens = [
      ...(cv?.detectedTextLines || []),
      ...(localOcr?.lines || []),
      ...(localOcr?.tokens || []),
    ].filter(Boolean);

    if (combinedTokens.length > 0) {
      const scoredTags = MeterRecognitionEngine.scoreMeterTagCandidates(combinedTokens);
      if (scoredTags.length > 0) {
        const top = scoredTags[0];
        return {
          success: true,
          tagDetected: top.tag,
          entitiesDetected: scoredTags.slice(0, 6).map((t) => t.tag),
          detectedObjects: [...(localOcr?.boxes || []), ...(cv?.objects || [])].slice(0, 6),
          qualityReport: cv?.quality || null,
          confidence: 0.89,
          message: `Identified Meter Tag locally: ${top.tag}`,
          notes: top.reason,
          source: 'on_device_ocr',
        };
      }
    }

    return {
      success: false,
      tagDetected: undefined,
      entitiesDetected: [],
      detectedObjects: cv?.objects || [],
      qualityReport: cv?.quality || null,
      confidence: 0,
      message: cv?.quality?.isBlurry
        ? 'Photo appears blurry. Hold steady with good lighting or select consumer below.'
        : 'No tag or serial detected. Frame the meter badge or select the consumer account directly below.',
      source: 'offline_client',
    };
  }

  /**
   * Universal OCR & Number Recognition + Object Detection for ANY photographed meter, document, or physical object.
   */
  static async analyzeUniversalPhoto(imageBase64: string): Promise<UniversalOCRResult> {
    const cvPromise = VisionAnalysisService.analyzeDataUrl(imageBase64, 'universal').catch(() => null);
    const isOffline =
      (typeof navigator !== 'undefined' && !navigator.onLine) ||
      (typeof window !== 'undefined' && window.localStorage?.getItem('twd_simulated_offline') === 'true');

    if (!isOffline) {
      try {
        const response = await universalApiFetch('/api/ocr/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64,
            mode: 'universal',
          }),
        });

        if (response.ok) {
          const data = await response.json().catch(() => ({}));
          const cv = await cvPromise;
          if (data && data.status !== 'AI_UNAVAILABLE' && data.status !== 'AI_UPSTREAM_ERROR' && !data.isOfflineFallback) {
            const serverBoxes: DetectedObjectBox[] = Array.isArray(data.detectedObjects)
              ? data.detectedObjects
              : [];
            const combinedBoxes = serverBoxes.length > 0 ? serverBoxes : cv?.objects || [];
            const numbersDetected: UniversalNumberItem[] = Array.isArray(data.numbersDetected)
              ? data.numbersDetected
              : [];
            const fullText = String(data.fullText || '').trim();
            const primaryNumber = data.primaryNumber || numbersDetected[0]?.value || null;

            if (data.success || numbersDetected.length > 0 || fullText.length > 0) {
              return {
                success: true,
                subjectType: data.subjectType || 'physical_object',
                primaryNumber,
                numbersDetected,
                fullText,
                detectedObjects: combinedBoxes,
                qualityReport: cv?.quality || null,
                confidence: data.confidence || 0.93,
                notes: data.notes,
                message:
                  data.message ||
                  `Detected ${combinedBoxes.length} object(s) and ${numbersDetected.length} number(s).`,
                source: data.source || 'universal_vision_ocr_gemini',
              };
            }
          }
        }
      } catch (err) {
        console.warn('Universal Vision OCR network fallback to on-device OCR:', err);
      }
    }

    // Genuine on-device OCR (Native TextDetector + Tesseract.js + Pixel CV boundary detection)
    const [cv, localOcr] = await Promise.all([
      cvPromise,
      RealTimeScanner.recognizeDataUrl(imageBase64).catch(() => null),
    ]);

    const allText = localOcr?.text || (cv?.detectedTextLines || []).join('\n');
    const rawNumbers = Array.from(
      new Set([
        ...(localOcr?.numbers || []),
        ...(cv?.detectedNumbers || []),
        ...extractNumericTokensFromText(allText),
      ])
    );

    const numbersDetected: UniversalNumberItem[] = rawNumbers.map((val) => {
      const clean5 = val.replace(/\D/g, '');
      const label =
        /^\d{5}$/.test(clean5) && val === clean5
          ? '5-Digit Register / Code'
          : val.includes('.')
          ? 'Decimal / Measurement'
          : val.includes('-') || val.includes('/')
          ? 'Reference / Date / Serial'
          : 'Detected Number';
      return { value: val, label };
    });

    const detectedObjects = [...(localOcr?.boxes || []), ...(cv?.objects || [])].slice(0, 8);
    const hasReadableContent = numbersDetected.length > 0 || allText.trim().length > 0;
    const isBlurry = Boolean(cv?.quality?.isBlurry);

    return {
      success: hasReadableContent,
      subjectType: detectedObjects.some((o) => o.category === 'document')
        ? 'document'
        : detectedObjects.some((o) => o.category === 'odometer' || o.category === 'meter')
        ? 'water_meter'
        : 'physical_object',
      primaryNumber: numbersDetected[0]?.value || null,
      numbersDetected,
      fullText: allText.trim(),
      detectedObjects,
      qualityReport: cv?.quality || null,
      confidence: hasReadableContent ? 0.88 : 0.35,
      notes: cv?.quality?.guidanceMessage,
      message: hasReadableContent
        ? `On-device OCR extracted ${numbersDetected.length} number(s) across ${detectedObjects.length} detected region(s).`
        : isBlurry
        ? 'Image is blurry — hold steady and improve lighting to read numbers.'
        : 'No clear numbers detected. Try moving closer or adjusting lighting.',
      source: 'on_device_universal_ocr',
    };
  }

  /**
   * Analyzes the real captured meter photo via Vision OCR + Computer Vision quality diagnostics
   */
  static async analyzeMeterPhoto(
    imageBase64: string,
    previousReading?: number,
    meterSerial?: string
  ): Promise<OCRResult> {
    const prev = previousReading || 0;
    const cvPromise = VisionAnalysisService.analyzeDataUrl(imageBase64, 'meter').catch(() => null);
    const isOffline =
      (typeof navigator !== 'undefined' && !navigator.onLine) ||
      (typeof window !== 'undefined' && window.localStorage?.getItem('twd_simulated_offline') === 'true');

    // 1. Try server OCR if online
    if (!isOffline) {
      try {
        const response = await universalApiFetch('/api/ocr/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64,
            mode: 'reading',
            previousReading: prev,
            meterSerial: meterSerial || '',
          }),
        });

        if (response.ok) {
          const data = await response.json().catch(() => ({}));
          const cv = await cvPromise;

          if (data && data.success && data.readingValue !== null && data.readingValue !== undefined && !data.isOfflineFallback) {
            const rawVal = String(data.readingValue).replace(/\D/g, '').slice(0, 5);
            const readingVal = Math.min(99999, Math.max(0, parseInt(rawVal, 10) || 0));
            const formatted5 = String(readingVal).padStart(5, '0');
            return {
              success: true,
              status: 'SUCCESS',
              readingValue: readingVal,
              odometerFormatted: formatted5,
              confidence: data.confidence || 0.95,
              digits: formatted5.split(''),
              meterSerialDetected: data.meterSerialDetected || meterSerial || '',
              meterCondition: data.meterCondition || 'Normal',
              potentialLeak: !!data.potentialLeak,
              notes: data.notes || 'Identified from camera image.',
              source: 'camera_vision_ocr',
              message: `Detected reading: ${formatted5} cu.m.`,
              detectedObjects:
                Array.isArray(data.detectedObjects) && data.detectedObjects.length > 0
                  ? data.detectedObjects
                  : cv?.objects || [],
              qualityReport: cv?.quality || null,
            };
          }

          if (data && data.status === 'REJECTED_INVALID_READING') {
            return {
              success: false,
              status: 'REJECTED_INVALID_READING',
              readingValue: 0,
              odometerFormatted: '-----',
              confidence: 0,
              digits: ['-', '-', '-', '-', '-'],
              meterSerialDetected: meterSerial || '',
              meterCondition: 'Invalid Reading',
              potentialLeak: false,
              notes: data.notes || 'Reading less than baseline.',
              source: 'camera_vision_ocr',
              message:
                data.message ||
                `Detected reading is less than previous record (${formatOdometerReading(prev)} cu.m.). Please check meter.`,
              detectedObjects: data.detectedObjects || cv?.objects || [],
              qualityReport: cv?.quality || null,
            };
          }
        }
      } catch (err) {
        console.warn('Camera OCR recognition network note:', err);
      }
    }

    // 2. Client-Side Offline Detection (Native TextDetector + Tesseract.js + Multi-ROI)
    const cv = await cvPromise;
    try {
      const clientVal = await this.clientDetectDigits(imageBase64, prev);
      if (clientVal !== null) {
        const formatted5 = formatOdometerReading(clientVal);
        return {
          success: true,
          status: 'SUCCESS',
          readingValue: clientVal,
          odometerFormatted: formatted5,
          confidence: 0.94,
          digits: formatted5.split(''),
          meterSerialDetected: meterSerial || '',
          meterCondition: 'Normal',
          potentialLeak: false,
          notes: 'Identified via device optical vision sensor.',
          source: 'device_optical_ocr',
          message: `Auto-identified: ${formatted5} cu.m. (Optical Vision)`,
          detectedObjects: cv?.objects || [],
          qualityReport: cv?.quality || null,
        };
      }

      const tessMeter = await RealTimeScanner.recognizeMeterFromDataUrl(imageBase64, prev);
      if (tessMeter) {
        return {
          success: true,
          status: 'SUCCESS',
          readingValue: tessMeter.readingValue,
          odometerFormatted: tessMeter.formatted5Digits,
          confidence: tessMeter.confidence,
          digits: tessMeter.digits,
          meterSerialDetected: meterSerial || '',
          meterCondition: 'Normal',
          potentialLeak: false,
          notes: 'Identified via on-device Tesseract odometer engine.',
          source: tessMeter.source,
          message: `Auto-identified: ${tessMeter.formatted5Digits} cu.m. (On-Device OCR)`,
          detectedObjects: cv?.objects || [],
          qualityReport: cv?.quality || null,
        };
      }
    } catch {}

    // 3. Reject if severely blurry and no digits found
    if (cv?.quality && cv.quality.laplacianVariance < 18) {
      return {
        success: false,
        status: 'REJECTED_BLURRY',
        readingValue: 0,
        odometerFormatted: '-----',
        confidence: 0,
        digits: ['-', '-', '-', '-', '-'],
        meterSerialDetected: meterSerial || '',
        meterCondition: 'Blurry Capture',
        potentialLeak: false,
        notes: cv.quality.guidanceMessage,
        source: 'cv_blur_detector',
        message: 'Photo is too blurry to read digits reliably. Hold camera steady or adjust lighting and retake.',
        detectedObjects: cv.objects || [],
        qualityReport: cv.quality,
      };
    }

    // 4. Resilient Offline Snapshot Mode: Photo is captured; presents the 5 odometer dials for reader confirmation
    const formattedBaseline = formatOdometerReading(prev);
    return {
      success: true,
      status: 'FAIL_SAFE_MANUAL_REQUIRED',
      readingValue: prev,
      odometerFormatted: formattedBaseline,
      confidence: 0.85,
      digits: formattedBaseline.split(''),
      meterSerialDetected: meterSerial || '',
      meterCondition: 'Normal',
      potentialLeak: false,
      notes: 'Snapshot captured. Please verify or adjust the 5 digits on the dial below.',
      source: 'offline_camera_snapshot',
      message: 'Camera snapshot captured. Please confirm the 5 digits on the dial below.',
      detectedObjects: cv?.objects || [],
      qualityReport: cv?.quality || null,
    };
  }
}
