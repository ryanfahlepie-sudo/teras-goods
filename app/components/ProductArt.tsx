// Line drawings made for this demo.

import type { Product } from '../../lib/catalog.ts';

const SHAPES: Record<Product['art'], React.ReactNode> = {
  mug: <><path fill="#fff" d="M38 24h38v38a8 8 0 0 1-8 8H46a8 8 0 0 1-8-8z" /><path d="M76 34h7a9 9 0 0 1 0 20h-7M38 31h38" /></>,
  box: <><path fill="#fff" d="M28 38h64v34H28zM24 28h72v10H24z" /><path d="M60 28v44M60 28c-14-18-24-4 0 0 24-4 14-18 0 0" /></>,
  bag: <><path fill="#fff" d="M42 20h36l4 52H38zM42 20v-6h36v6" /><path d="M50 42h20v16H50z" /></>,
  cone: <><path fill="#fff" d="M34 24h52L68 58H52zM46 58h28v8H46z" /><path d="M50 30l6 22M60 30v22M70 30l-6 22" /></>,
  filter: <><path fill="#fff" d="M30 22h60L74 68H46z" /><path d="M36 40h48M42 56h36" /></>,
  grinder: <><path fill="#fff" d="M46 34h28v38H46zM50 26h20v8H50z" /><path d="M60 26V16h22M82 12v8M46 50h28" /></>,
};

export function ProductArt({ product }: { product: Product }) {
  return (
    <div className="art" style={{ background: product.color }}>
      <svg viewBox="0 0 120 90" fill="none" stroke="#2b2b2b" strokeWidth="2" strokeLinejoin="round"
        strokeLinecap="round" aria-hidden="true">
        {SHAPES[product.art]}
      </svg>
    </div>
  );
}
