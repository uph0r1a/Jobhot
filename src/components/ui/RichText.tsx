import { Fragment } from 'react';
import { cx } from '../../lib/format';
import { parseRichText, type Inline } from '../../lib/richText';

export const InlineText = ({ parts }: { parts: Inline[] }) =>
    parts.map(({ text, bold, italic }, index) => {
        const content = italic ? <em>{text}</em> : text;
        return <Fragment key={index}>{bold ? <strong className="font-bold text-ink">{content}</strong> : content}</Fragment>;
    });

/** A formatted job text (lib/richText.ts). Everything is rendered as React text, so typed HTML stays visible text. */
/** `className` goes on each block, not the wrapper: the reading measure (`reading`) belongs to the paragraph itself. */
const RichText = ({ text, className }: { text: string; className?: string }) => (
    <div className="space-y-3">
        {parseRichText(text).map((block, index) => {
            if (block.kind === 'p')
                return (
                    <p key={index} className={className}>
                        {block.lines.map((line, at) => (
                            <Fragment key={at}>
                                {at > 0 && <br />}
                                <InlineText parts={line} />
                            </Fragment>
                        ))}
                    </p>
                );
            const items = block.items.map((item, at) => (
                <li key={at} className="pl-1">
                    <InlineText parts={item} />
                </li>
            ));
            return block.kind === 'ul' ? (
                <ul key={index} className={cx('list-disc space-y-1 pl-6 marker:text-muted', className)}>
                    {items}
                </ul>
            ) : (
                <ol key={index} start={block.start} className={cx('list-decimal space-y-1 pl-6 marker:text-muted', className)}>
                    {items}
                </ol>
            );
        })}
    </div>
);

export default RichText;
