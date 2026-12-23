import { Mail, Phone, MapPin } from 'lucide-react';
import type { Cv } from './model';
export function Document({ cv: c, avatar }: { cv: Cv; avatar?: string }) {
    const portrait = c.photo && avatar && <img src={avatar} alt="" />;
    const contact = (
        <div className="cv-contact">
            {c.email && (
                <span>
                    <Mail />
                    {c.email}
                </span>
            )}
            {c.phone && (
                <span>
                    <Phone />
                    {c.phone}
                </span>
            )}
            {c.address && (
                <span>
                    <MapPin />
                    {c.address}
                </span>
            )}
        </div>
    );
    const section = (label: string, value: string) =>
        value.trim() && (
            <div className="cv-section">
                <strong>{label}</strong>
                <div>{value}</div>
            </div>
        );
    const skills = section(
        'Kỹ năng',
        c.skills
            .split(',')
            .map((s) => s.trim())
            .join(c.template === 0 ? '\n' : '   •   '),
    );
    return (
        <div className={'cv-paper cv-t' + c.template}>
            {c.template === 0 && (
                <div className="cv-side">
                    {portrait}
                    <strong>Liên hệ</strong>
                    {contact}
                    {skills}
                    {section('Học vấn', c.education)}
                </div>
            )}
            <div className="cv-body">
                <div className="cv-head">
                    {c.template === 2 && portrait}
                    <div>
                        <b>{c.name}</b>
                        <div>{c.position}</div>
                    </div>
                </div>
                {c.template !== 0 && contact}
                {section('Giới thiệu', c.bio)}
                {c.work.trim() && (
                    <div className="cv-section">
                        <strong>Kinh nghiệm làm việc</strong>
                        {c.work.split(/\n\s*\n/).map((job, i) => {
                            const [first, ...lines] = job.split('\n');
                            return (
                                <div className="cv-job" key={i}>
                                    <b>{first}</b>
                                    {lines.join('\n')}
                                </div>
                            );
                        })}
                    </div>
                )}
                {c.template !== 0 && (
                    <>
                        {section('Học vấn', c.education)}
                        {skills}
                    </>
                )}
            </div>
        </div>
    );
}
