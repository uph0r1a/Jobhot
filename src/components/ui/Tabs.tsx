import type { ReactNode } from 'react';
import * as Radix from '@radix-ui/react-tabs';

interface TabsProps {
    /** Names the tab list for screen readers. */
    label: string;
    tabs: ReadonlyArray<{ value: string; label: string; content: ReactNode }>;
    value?: string;
    defaultValue?: string;
    onValueChange?: (value: string) => void;
}

/** Arrow keys move between tabs; only the selected one is in the Tab order. */
const Tabs = ({ label, tabs, defaultValue, ...props }: TabsProps) => (
    <Radix.Root defaultValue={defaultValue ?? tabs[0]?.value ?? ''} {...props}>
        <Radix.List aria-label={label} className="flex gap-1 overflow-x-auto border-b border-line">
            {tabs.map((tab) => (
                <Radix.Trigger
                    key={tab.value}
                    value={tab.value}
                    className="min-h-11 whitespace-nowrap border-b-2 border-transparent px-4 text-sm font-bold text-muted focus-ring data-[state=active]:border-ember data-[state=active]:text-ink"
                >
                    {tab.label}
                </Radix.Trigger>
            ))}
        </Radix.List>
        {tabs.map((tab) => (
            <Radix.Content key={tab.value} value={tab.value} className="pt-4 focus-ring">
                {tab.content}
            </Radix.Content>
        ))}
    </Radix.Root>
);

export default Tabs;
