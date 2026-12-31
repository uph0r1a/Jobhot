import type { ReactElement } from 'react';
import * as Radix from '@radix-ui/react-tooltip';

/** A hint on hover and keyboard focus; Esc dismisses it. Touch screens never see it, so it must not carry anything needed to use the control. */
const Tooltip = ({ content, children, defaultOpen = false }: { content: string; children: ReactElement; defaultOpen?: boolean }) => (
    <Radix.Provider delayDuration={300}>
        <Radix.Root defaultOpen={defaultOpen}>
            <Radix.Trigger asChild>{children}</Radix.Trigger>
            <Radix.Portal>
                <Radix.Content sideOffset={6} collisionPadding={8} className="z-50 max-w-64 rounded-lg bg-ink px-3 py-2 text-xs font-semibold text-cream">
                    {content}
                </Radix.Content>
            </Radix.Portal>
        </Radix.Root>
    </Radix.Provider>
);

export default Tooltip;
