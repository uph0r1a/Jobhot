import { extendTailwindMerge } from 'tailwind-merge';
import { cx, type CxOptions } from 'class-variance-authority';

// tailwind-merge has to be told the project's own radius names, or `rounded-pill` would not replace `rounded-control`.
const merge = extendTailwindMerge({ extend: { theme: { radius: ['control', 'card', 'pill'] } } });

/** Class names for library components: a later class replaces an earlier one that sets the same property, so `className` can override a variant. */
export const cn = (...classes: CxOptions): string => merge(cx(...classes));
