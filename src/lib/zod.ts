// Every schema file imports zod from here, so the two rules below cannot be forgotten.
// `zod/mini` is the tree-shakeable build: the full one triples the size and carries an outside address the CSP check refuses.
import * as z from 'zod/mini';

// Zod compiles object schemas with `new Function` where it can. The production CSP has no 'unsafe-eval', and even the probe for it reports a violation.
z.config({ jitless: true });

type Checks<T> = { [K in keyof T]?: (values: T) => string };

/** Runs every check on one object, so a cross-field rule is judged even while another field is still wrong. A check returns the message, or `''`. */
export const judged = <S extends Record<string, z.ZodMiniType>>(shape: S, checks: Checks<z.output<z.ZodMiniObject<S>>>) =>
    z.object(shape).check(
        z.superRefine((values, context) => {
            for (const [field, check] of Object.entries(checks) as Array<[string, (value: typeof values) => string]>) {
                const message = check(values);
                if (message) context.addIssue({ code: 'custom', path: [field], message });
            }
        }),
    );

/** The first message of each wrong field, keyed by field name; `{}` when the values pass. For forms that keep their own state. */
export const fieldErrors = <T>(schema: z.ZodMiniType<unknown, T>, values: T): Partial<Record<keyof T & string, string>> => {
    const errors: Partial<Record<string, string>> = {};
    const result = schema.safeParse(values);
    if (!result.success) for (const issue of result.error.issues) errors[String(issue.path[0])] ??= issue.message;
    return errors as Partial<Record<keyof T & string, string>>;
};

export { z };
