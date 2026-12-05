import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

interface ScreenTransitionProps {
  screenKey: string;
  lockHeight?: boolean;
  children: React.ReactNode;
}

export const ScreenTransition: React.FC<ScreenTransitionProps> = ({
  screenKey,
  lockHeight = false,
  children,
}) => {
  const shouldReduceMotion = useReducedMotion();

  return (
    <motion.div
      key={screenKey}
      initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0.96 }}
      animate={{ opacity: 1 }}
      transition={{
        duration: shouldReduceMotion ? 0 : 0.12,
        ease: [0.16, 1, 0.3, 1],
      }}
      className={
        lockHeight
          ? 'w-full flex-1 h-full min-h-0 flex flex-col overflow-hidden'
          : 'w-full flex-1 flex flex-col'
      }
    >
      {children}
    </motion.div>
  );
};
