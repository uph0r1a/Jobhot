import { Link } from 'react-router-dom';
import { LEGAL_DATE, operator as configured } from '../lib/legal';

const english = (value: string) => (value === '[chưa được cấu hình]' ? '[not configured]' : value);
const operator = { name: english(configured.name), address: english(configured.address), privacyEmail: english(configured.privacyEmail) };

// English translation of Privacy.tsx (FEAT-24), for legal review. Change both together.
const DATA: Array<[string, string]> = [
    ['Account', 'Full name, e-mail, password (stored only as a hash, never the original), account type, avatar, and the language you use.'],
    ['Job seeker profile', 'Industry, phone number, date of birth, gender, address, position, experience, skills, introduction, education, website and CV file, if you enter or upload them.'],
    ['Employer profile', 'Company name, size, industry and website, and the job posts you publish.'],
    [
        'Applications and saved jobs',
        'The applications you sent (with their status), the jobs you saved and the companies you follow (only you see these; employers do not know who follows them, and no e-mail is sent).',
    ],
    ['Application messages', 'Content, sender, time sent and read state are stored with the application so that applicant and employer can talk.'],
    [
        'Push notifications (optional)',
        'Only if you turn them on for a device: the delivery address and encryption key issued by the browser. The content (job title, application status) is encrypted and sent through the browser’s notification service (Google, Mozilla, Apple or Microsoft), and may appear on the lock screen. Deleted when you turn it off, sign out or delete your account.',
    ],
    [
        'Contact and ratings',
        'What you send through the contact form (name, e-mail, message) with the network part of your IP address at the time (the part that points to one device is dropped before saving), to prevent abuse. A site rating keeps only the score, comment, time and a random code that lets you change it for 24 hours; no IP address.',
    ],
    ['Password reset', 'E-mail, confirmation code (stored only as a hash) and number of attempts.'],
    ['Administration log', 'Administrative actions on accounts and job posts, for control and traceability.'],
    [
        'Browser storage',
        'Your sign-in session is in an HttpOnly cookie set by the JobHot server; the web page cannot read it, it is used only for signing in and is not an advertising cookie. In localStorage the browser keeps only two non-sensitive flags: your “remember me” choice and the fact that you signed in. If you press “Save search”, those keywords and filters are also kept in this browser’s localStorage (at most 10, not sent to the server) until you delete them; the last six posts you viewed are kept the same way. A light or dark theme choice (key jobhot:theme) and a language choice (key jobhot.language) are kept there too. If you are a signed-in applicant, saved searches live in your account on the server, and when you turn on “new job e-mails”, JobHot e-mails your account address until you turn it off (on the jobs page or with the link in the e-mail). If you rate the site, a random id and your stars are kept here (key jobhot:rating) so that sending again within 24 hours replaces the rating instead of adding one; the id is sent with the rating and stored with it on the server. Name, e-mail, role and picture stay only in the page’s memory and are fetched again each time you open it. JobHot uses no advertising cookies and no third-party analytics.',
    ],
    [
        'Browser error reports (optional)',
        'Only if you press “Allow error reports” in the privacy notice: when a page fails, the browser sends the JobHot server the error message, error type, page path (without parameters or ids) and position in the code. No cookies, form contents, e-mail or name are sent. OFF by default; change it at any time under “Privacy settings” at the foot of the page. The choice is remembered in localStorage (key jobhot.consent, with the date).',
    ],
];

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section className="mt-10">
        <h2 className="text-2xl">{title}</h2>
        <div className="mt-3 flex flex-col gap-3">{children}</div>
    </section>
);

const PrivacyEn = () => (
    <article className="mx-auto max-w-reading px-4 pb-20 pt-10 md:pt-14">
        <h1 className="text-4xl md:text-5xl">Privacy policy</h1>
        <p className="mt-2 text-sm text-muted">
            Version of {LEGAL_DATE}. This policy covers personal data processed under Vietnam’s Law on Personal Data Protection No. 91/2025/QH15 and Decree 356/2025/ND-CP. This is a translation; if it
            differs from the Vietnamese text, the Vietnamese text applies.
        </p>
        <Section title="1. Who is responsible">
            <p>
                Data controller and processor: <strong>{operator.name}</strong>, address {operator.address}. Send any request about personal data to{' '}
                <a className="font-bold text-ember-deep underline" href={`mailto:${operator.privacyEmail}`}>
                    {operator.privacyEmail}
                </a>
                .
            </p>
        </Section>
        <Section title="2. What we collect">
            <ul className="flex flex-col gap-3">
                {DATA.map(([title, body]) => (
                    <li key={title}>
                        <strong>{title}.</strong> {body}
                    </li>
                ))}
            </ul>
            <p>
                Some profile details (phone number, date of birth, address, CV) may be sensitive personal data or reveal who you are. You do not have to fill them in; do so only if you want employers
                to see them.
            </p>
        </Section>
        <Section title="3. Purposes and legal basis">
            <p>
                We process data to create and protect accounts, show profiles and job posts, pass applications to the right employer, send service e-mails (welcome, password reset codes), answer
                contact requests, prevent abuse and meet legal duties. The main bases are your consent at sign-up, the contract for using the service and our legitimate interest in system security.
            </p>
            <p>Your profile and CV are sent to an employer only when you apply to their post yourself.</p>
        </Section>
        <Section title="4. Who receives the data">
            <p>
                Employers receive your profile when you apply. Server hosting and e-mail providers process data on our instructions. We do not sell personal data. We give it to state authorities only
                on a lawful request.
            </p>
        </Section>
        <Section title="5. How long we keep it">
            <p>
                Application messages are kept with the application and deleted when the application or either party’s account is permanently deleted. Withdrawing an application hides the conversation
                but does not delete the messages.
            </p>
            <p>
                Account and profile data are kept until you ask for deletion. IP addresses attached to contact messages are deleted after 12 months (the message stays). Password reset requests are
                deleted after 30 days. Proof of your consent (text version and time) is kept with the account. Database backups may still contain deleted data until the backup rotates out.
            </p>
        </Section>
        <Section title="6. Your rights">
            <p>
                You have the right to be informed, to consent or withdraw consent, to access, correct and delete, to restrict or object to processing, to request a copy of your data and to complain.
                You can edit most information on the{' '}
                <Link to="/account" className="font-bold text-ember-deep underline">
                    Account
                </Link>{' '}
                page.
            </p>
            <p>
                You can download a copy of your data and delete your account on the account settings page. To withdraw consent another way, e-mail the address in section 1 from your registered
                address; we reply within the legal time limit. JobHot records the time and browser of each sign-in session so that you can see and end them. An account with no record of consent is
                asked for it at sign-in. When an account is deleted, the profile, files, saved jobs, notifications, interview times and open-to-work status are removed; applications and invoices are
                kept, without the personal details in the profile. Withdrawing consent does not affect earlier processing, but we will no longer be able to provide the account.
            </p>
        </Section>
        <Section title="7. Security">
            <p>
                Passwords are hashed, connections use HTTPS, sign-in sessions can be revoked when the password changes, and administrator access is logged. No system is perfectly safe; if an incident
                affects your data, we will notify you as the rules require.
            </p>
        </Section>
        <Section title="8. Changes to this policy">
            <p>When the content changes, we change the version date at the top. For important changes we will ask for your consent again.</p>
        </Section>
        <p className="mt-10 text-sm text-muted">
            See also the{' '}
            <Link to="/terms" className="font-bold text-ember-deep underline">
                Terms of use
            </Link>
            .
        </p>
    </article>
);

export default PrivacyEn;
