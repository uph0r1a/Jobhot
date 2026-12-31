import i18n from '../../i18n';
import { useId, useState, type DragEvent } from 'react';
import { Upload } from 'lucide-react';
import { cn } from '../../lib/cn';

interface FileDropzoneProps {
    label: string;
    /** Extensions, e.g. ".pdf,.docx". A convenience for the person: the server still checks the file. */
    accept: string;
    maxBytes: number;
    onFile: (file: File) => void;
    hint?: string;
    disabled?: boolean;
}

/** One file, by dropping it or through the file dialog (the keyboard way in). */
const FileDropzone = ({ label, accept, maxBytes, onFile, hint, disabled }: FileDropzoneProps) => {
    const [over, setOver] = useState(false);
    const [error, setError] = useState('');
    const id = useId();

    const take = (file: File | undefined) => {
        if (!file || disabled) return;
        const extensions = accept
            .toLowerCase()
            .split(',')
            .map((part) => part.trim());
        if (!extensions.some((extension) => file.name.toLowerCase().endsWith(extension))) return setError(i18n.t('Chỉ nhận tệp {{v0}}.', { v0: extensions.join(', ') }));
        if (file.size > maxBytes) return setError(i18n.t('Tệp lớn hơn {{v0}} MB.', { v0: Math.round(maxBytes / 1024 / 1024) }));
        setError('');
        onFile(file);
    };

    const drop = (event: DragEvent) => {
        event.preventDefault();
        setOver(false);
        take(event.dataTransfer.files[0]);
    };

    return (
        <div>
            <label
                htmlFor={id}
                onDragOver={(event) => {
                    event.preventDefault();
                    setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={drop}
                className={cn(
                    'relative flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed border-line-strong bg-surface px-4 py-6 text-center focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink',
                    over && 'border-ember bg-ember-soft',
                    disabled && 'pointer-events-none opacity-60',
                )}
            >
                <Upload className="size-6" aria-hidden="true" />
                <span className="text-sm font-bold">{label}</span>
                {hint && <span className="text-xs text-muted">{hint}</span>}
                <input
                    id={id}
                    type="file"
                    accept={accept}
                    disabled={disabled}
                    aria-label={label}
                    className="sr-only"
                    onChange={(event) => {
                        take(event.target.files?.[0]);
                        event.target.value = ''; // the same file can be chosen again after a correction
                    }}
                />
            </label>
            {error && (
                <p role="alert" className="mt-2 text-sm text-danger">
                    {error}
                </p>
            )}
        </div>
    );
};

export default FileDropzone;
