import { Link } from 'react-router-dom';
import { LEGAL_DATE, operator as configured } from '../lib/legal';

const english = (value: string) => (value === '[chưa được cấu hình]' ? '[not configured]' : value);
const operator = { name: english(configured.name), address: english(configured.address), privacyEmail: english(configured.privacyEmail) };

// English translation of Terms.tsx (FEAT-24), for legal review. Change both together.
const RULES: Array<[string, string]> = [
    [
        '1. The service',
        `JobHot is run by ${operator.name}. JobHot connects job seekers with employers; JobHot is not the employer and does not guarantee hiring outcomes or the information users post.`,
    ],
    [
        '2. Accounts',
        'You give accurate information, keep your password secret and are responsible for what happens in your account. You are old enough under the law to enter into this agreement yourself (or a legal representative agrees). We may lock accounts that break these terms.',
    ],
    ['3. Job seekers', 'You guarantee that your profile and CV are yours and truthful. When you apply, your profile is sent to the employer of that job post.'],
    [
        '4. Employers',
        'Job posts must be genuine, lawful, non-discriminatory and must not charge applicants. Posts may be reviewed before they appear and may be removed. You use applicant profiles only to recruit for that post and follow the law on personal data.',
    ],
    [
        '5. Prohibited conduct',
        'Posting false or fraudulent content, breaking the law or the rights of others; collecting data in bulk; deliberately gaining unauthorised access or disrupting the service.',
    ],
    ['6. Your content', 'You keep the rights to your content and allow JobHot to store, display and transfer it as far as needed to run the service.'],
    [
        '7. Limitation of liability',
        'The service is provided as is. To the extent the law allows, JobHot is not liable for indirect damage arising from using the service or from content posted by users.',
    ],
    ['8. Termination', 'You may ask for your account to be deleted at any time under the Privacy policy. We may stop serving accounts that break these terms.'],
    ['9. Governing law', 'These terms are governed by the law of Vietnam. Disputes are settled by negotiation; failing that, by the competent court in Vietnam.'],
];

const TermsEn = () => (
    <article className="mx-auto max-w-reading px-4 pb-20 pt-10 md:pt-14">
        <h1 className="text-4xl md:text-5xl">Terms of use</h1>
        <p className="mt-2 text-sm text-muted">
            Version of {LEGAL_DATE}. Operator: {operator.name}, {operator.address}. Contact: {operator.privacyEmail}. This is a translation; if it differs from the Vietnamese text, the Vietnamese text
            applies.
        </p>
        {RULES.map(([title, body]) => (
            <section key={title} className="mt-8">
                <h2 className="text-2xl">{title}</h2>
                <p className="mt-2">{body}</p>
            </section>
        ))}
        <p className="mt-10 text-sm text-muted">
            How we handle personal data:{' '}
            <Link to="/privacy" className="font-bold text-ember-deep underline">
                Privacy policy
            </Link>
            .
        </p>
    </article>
);

export default TermsEn;
