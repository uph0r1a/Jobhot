// MIG-04 (static part): the import tool keeps its promises that no run could notice. The behaviour is `bash scripts/check-import.sh` (real MariaDB).
import { PathOrFileDescriptor } from 'fs';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: PathOrFileDescriptor) => readFileSync(p, 'utf8');
const tool = read('backend/import/legacy_import.py');
const test = read('backend/import/test_legacy_import.py');
const doc = read('docs/legacy-import.md');

describe('legacy import (MIG-04)', () => {
    it('never drops, truncates or deletes the database or its tables', () => {
        expect(tool).not.toMatch(/DROP\s+(DATABASE|TABLE|SCHEMA)/i);
        expect(tool).not.toMatch(/TRUNCATE\s+(TABLE\s+)?[`\w]/i);
        expect(tool).not.toMatch(/DELETE FROM (?!otp_tokens)/i);
    });

    it('does not read the PHP file that holds credentials, and prints no secret', () => {
        expect(tool).not.toContain('server/index.php');
        expect(tool).not.toMatch(/print\([^)]*\b(value|hexed|data_url|content|row)\b/);
    });

    it('requires the source time zone and the files directory (no silent default)', () => {
        for (const flag of ['--source-utc-offset', '--files-dir', '--database', '--dump']) expect(tool).toMatch(new RegExp(`add_argument\\("${flag}", required=True`));
    });

    it('applies every patch in backend/db and writes files under the API storage layout', () => {
        expect(tool).toContain('PATCH_DIR.glob("*.sql")');
        expect(tool).toContain('key[:2] / key');
        expect(read('backend/src/JobHot.Infrastructure/Files/LocalDiskFileStorage.cs')).toContain('Path.Combine(_root, key[..2], key)');
    });

    it('accepts legacy data: URLs by header and magic bytes, with caps no smaller than the API upload limits', () => {
        const rules = read('backend/src/JobHot.Application/Common/Validation.cs');
        // The API takes files (API-06); only the importer still reads the data: URLs the PHP database stored.
        expect(rules).not.toContain('base64');
        expect(rules).toContain('MaxAvatarBytes = 2 * 1024 * 1024');
        expect(rules).toContain('MaxCvBytes = 5 * 1024 * 1024');
        expect(tool).toContain('MAX_AVATAR_LENGTH = 2_800_000');
        expect(tool).toContain('MAX_CV_LENGTH = 14_000_000');
        expect(tool).toContain('application/pdf|application/msword|application/vnd\\.openxmlformats-officedocument\\.wordprocessingml\\.document|application/octet-stream');
    });

    it('has a test for each promise and is documented and linked', () => {
        for (const name of [
            'test_times_moved_to_utc',
            'test_blobs_became_files',
            'test_bad_blobs_are_skipped_and_reported',
            'test_text_is_nfc',
            'test_marker_and_second_run_refused',
            'test_failure_removes_written_files',
            'test_refusals_change_nothing',
        ])
            expect(test).toContain(name);
        expect(doc).toContain('--source-utc-offset');
        expect(read('AGENTS.md')).toContain('scripts/check-import.sh');
    });

    it('the demo-account guard uses the list of check-no-test-users.sh', () => {
        expect(tool).toContain('test-user-query');
        expect(read('scripts/check-no-test-users.sh')).toContain('test-user-query');
    });
});
