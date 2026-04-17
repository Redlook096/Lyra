'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useAnimationControls, type Variants } from 'framer-motion';
import { cn } from '@/lib/utils';
import { SiriOrb } from '@/components/SiriOrb';

const CONSTANTS = {
  itemSize: 48,
  containerSize: 250,
  openStagger: 0.02,
  closeStagger: 0.07,
} as const;

const STYLES: Record<string, Record<string, string>> = {
  item: {
    container:
      'rounded-full flex items-center justify-center absolute border border-white/10 bg-white/8 hover:bg-white/12 cursor-pointer backdrop-blur-md shadow-[0_10px_30px_rgba(0,0,0,0.45)]',
    label:
      'text-[11px] text-white/80 absolute top-full left-1/2 -translate-x-1/2 mt-2 whitespace-nowrap rounded-full border border-white/10 bg-black/35 px-2 py-0.5',
  },
};

const pointOnCircle = (i: number, n: number, r: number, cx = 0, cy = 0) => {
  const theta = (2 * Math.PI * i) / n - Math.PI / 2;
  const x = cx + r * Math.cos(theta);
  const y = cy + r * Math.sin(theta);
  return { x, y };
};

export type RadialMenuItem = {
  id: string;
  label: string;
  icon: React.ReactNode;
  onSelect: () => void;
};

export function RadialCommandMenu({
  open,
  onOpenChange,
  items,
  orbColors,
  onVisibilityChange,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: RadialMenuItem[];
  orbColors?: { bg?: string; c1?: string; c2?: string; c3?: string };
  onVisibilityChange?: (visible: boolean) => void;
  className?: string;
}) {
  const openableItems = useMemo(() => items.filter((it) => Boolean(it?.id)), [items]);
  const [visible, setVisible] = useState(open);
  const [expanded, setExpanded] = useState(open);
  const ringControls = useAnimationControls();
  const itemsControls = useAnimationControls();

  const closeDurationMs = useMemo(() => {
    const t = CONSTANTS.closeStagger * (Math.max(openableItems.length, 1) + 2);
    return Math.round((t + 0.35) * 1000);
  }, [openableItems.length]);

  useEffect(() => {
    onVisibilityChange?.(visible);
  }, [onVisibilityChange, visible]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, onOpenChange]);

  useEffect(() => {
    if (expanded) {
      void ringControls.start({
        rotate: 360,
        transition: { duration: 16, ease: 'linear', repeat: Infinity },
      });
    } else {
      ringControls.stop();
      void ringControls.set({ rotate: 0 });
    }
  }, [expanded, ringControls]);

  useEffect(() => {
    if (open) {
      setVisible(true);
      queueMicrotask(() => setExpanded(true));
      void itemsControls.set({ rotate: 0, filter: 'blur(0px)' });
      return;
    }
    if (!visible) return;
    setExpanded(false);
    void itemsControls
      .start({
        rotate: -360,
        filter: 'blur(1px)',
        transition: {
          duration: CONSTANTS.closeStagger * (Math.max(openableItems.length, 1) + 2),
          ease: 'linear',
        },
      })
      .then(() => {
        void itemsControls.start({ rotate: 0, filter: 'blur(0px)', transition: { duration: 0 } });
      });

    const to = window.setTimeout(() => setVisible(false), closeDurationMs);
    return () => window.clearTimeout(to);
  }, [open, visible, closeDurationMs, itemsControls, openableItems.length]);

  const overlayVariants: Variants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { duration: 0.22, ease: [0.16, 1, 0.3, 1] } },
    exit: { opacity: 0, transition: { duration: 0.18, ease: [0.4, 0, 1, 1] } },
  };

  const panelVariants: Variants = {
    hidden: { opacity: 0, scale: 0.86, y: 16, rotate: -3, filter: 'blur(16px)' },
    visible: {
      opacity: 1,
      scale: 1,
      y: 0,
      rotate: 0,
      filter: 'none',
      transition: { duration: 0.28, ease: [0.16, 1, 0.3, 1] },
    },
    exit: {
      opacity: 0,
      scale: 0.9,
      y: 10,
      rotate: 4,
      filter: 'blur(18px)',
      transition: { duration: 0.22, ease: [0.4, 0, 1, 1] },
    },
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="radial-overlay"
          initial="hidden"
          animate="visible"
          exit="exit"
          variants={overlayVariants}
          onMouseDown={() => onOpenChange(false)}
          className={cn('fixed inset-0 z-[300] flex items-center justify-center bg-black/45 backdrop-blur-xl', className)}
        >
          <motion.div
            initial="hidden"
            animate="visible"
            exit="exit"
            variants={panelVariants}
            onMouseDown={(e) => e.stopPropagation()}
            className="relative flex items-center justify-center"
            style={{ width: CONSTANTS.containerSize, height: CONSTANTS.containerSize }}
            role="dialog"
            aria-modal="true"
            aria-label="Command menu"
          >
            <motion.div
              aria-hidden
              initial={false}
              animate={{
                opacity: expanded ? [0, 0.75, 0] : [0, 0.9, 0],
                scale: expanded ? [0.65, 1.05, 1.35] : [1, 1.18, 1.42],
              }}
              transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              className="absolute inset-[-46px] rounded-full"
              style={{
                background:
                  'radial-gradient(circle at center, rgba(255,255,255,0.20) 0%, rgba(255,255,255,0.10) 22%, rgba(255,255,255,0.00) 55%)',
              }}
            />

            <motion.div
              aria-hidden
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              className="absolute inset-[-60px] rounded-full"
              style={{
                background:
                  'radial-gradient(circle at center, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.06) 25%, rgba(255,255,255,0.00) 60%)',
              }}
            />

            <motion.div
              aria-hidden
              animate={ringControls}
              className="absolute inset-0 rounded-full"
              style={{
                background:
                  'radial-gradient(circle at center, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.06) 35%, rgba(255,255,255,0.00) 70%)',
              }}
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.75, filter: 'blur(18px)' }}
              animate={{
                opacity: expanded ? 1 : 0,
                scale: expanded ? 1 : 0.86,
                filter: expanded ? 'none' : 'blur(18px)',
              }}
              exit={{ opacity: 0, scale: 0.86, filter: 'blur(18px)' }}
              transition={{ duration: expanded ? 0.32 : 0.42, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-none relative z-10 will-change-transform"
            >
              <SiriOrb
                size="112px"
                colors={orbColors ?? { bg: 'transparent', c1: '#ffffff', c2: '#ffffff', c3: '#f8f9fa' }}
              />
            </motion.div>

            <motion.div
              aria-hidden
              initial={false}
              animate={{
                opacity: expanded ? 0 : [0, 1, 0],
                scale: expanded ? 0.92 : [0.85, 1.12, 1.5],
                filter: expanded ? 'blur(0px)' : ['blur(6px)', 'blur(2px)', 'blur(18px)'],
              }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-none absolute left-1/2 top-1/2 z-[9] h-[116px] w-[116px] -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{
                background:
                  'radial-gradient(circle at center, rgba(255,255,255,0.35) 0%, rgba(255,255,255,0.18) 26%, rgba(255,255,255,0.00) 62%)',
                boxShadow:
                  '0 0 0 0 rgba(255,255,255,0.0), 0 0 40px rgba(255,255,255,0.0), 0 0 110px rgba(255,255,255,0.0)',
              }}
            />

            <motion.div animate={itemsControls} className="absolute inset-0 z-20 flex items-center justify-center">
              {openableItems.map((item, index) => {
                const { x, y } = pointOnCircle(index, openableItems.length, CONSTANTS.containerSize / 2 - 22);
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    aria-label={item.label}
                    animate={{
                      x: expanded ? x : 0,
                      y: expanded ? y : 0,
                      opacity: expanded ? 1 : 0,
                      scale: expanded ? 1 : 0.22,
                      rotate: expanded ? 0 : -22,
                      filter: expanded ? 'none' : 'blur(10px)',
                      boxShadow: expanded ? '0 10px 30px rgba(0,0,0,0.45)' : '0 0 24px rgba(255,255,255,0.35)',
                    }}
                    whileHover={{ scale: 1.08 }}
                    whileTap={{ scale: 0.98 }}
                    transition={{
                      delay: expanded ? index * CONSTANTS.openStagger : index * CONSTANTS.closeStagger,
                      type: 'spring',
                      stiffness: expanded ? 300 : 420,
                      damping: expanded ? 30 : 26,
                    }}
                    className={cn('group absolute', STYLES.item.container)}
                    style={{ width: CONSTANTS.itemSize, height: CONSTANTS.itemSize }}
                    onClick={() => {
                      item.onSelect();
                      onOpenChange(false);
                    }}
                  >
                    <span className="grid place-items-center">{item.icon}</span>
                    <span
                      className={cn(
                        'pointer-events-none opacity-0 blur-[6px] transition-all duration-200 group-hover:opacity-100 group-hover:blur-0',
                        STYLES.item.label,
                      )}
                    >
                      {item.label}
                    </span>
                  </motion.button>
                );
              })}
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
