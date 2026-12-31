import type { ReactElement } from 'react';
import * as Radix from '@radix-ui/react-dropdown-menu';
import type { LucideIcon } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface MenuItem {
    label: string;
    onSelect: () => void;
    icon?: LucideIcon;
    danger?: boolean;
    disabled?: boolean;
}

/** A menu of actions behind a button. Not modal: a modal Radix menu locks scrolling with an injected <style>, which the CSP refuses. */
const DropdownMenu = ({ trigger, items, defaultOpen = false }: { trigger: ReactElement; items: readonly MenuItem[]; defaultOpen?: boolean }) => (
    <Radix.Root modal={false} defaultOpen={defaultOpen}>
        <Radix.Trigger asChild>{trigger}</Radix.Trigger>
        <Radix.Portal>
            <Radix.Content align="end" sideOffset={4} collisionPadding={8} className="z-50 min-w-48 rounded-control border border-line bg-surface p-1 text-ink shadow-(--shadow-sheet)">
                {items.map(({ label, onSelect, icon: Icon, danger, disabled = false }) => (
                    <Radix.Item
                        key={label}
                        onSelect={onSelect}
                        disabled={disabled}
                        className={cn(
                            'flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-3 text-sm font-semibold outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-60 data-[highlighted]:bg-sunken',
                            danger && 'text-danger',
                        )}
                    >
                        {Icon && <Icon className="size-4" aria-hidden="true" />}
                        {label}
                    </Radix.Item>
                ))}
            </Radix.Content>
        </Radix.Portal>
    </Radix.Root>
);

export default DropdownMenu;
