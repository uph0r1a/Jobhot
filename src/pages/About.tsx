import { Link } from 'react-router-dom';
import { Handshake, ShieldCheck, Zap, MapPinned } from 'lucide-react';
import Button from '../components/ui/Button';
import Avatar from '../components/ui/Avatar';
import Chip from '../components/ui/Chip';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useSession } from '../lib/auth';

// No headline numbers here on purpose: every claim on the page must be backed by data (design NEW-61).
const VALUES = [
    { icon: Handshake, title: 'Kết nối rõ ràng', desc: 'Người tìm việc và nhà tuyển dụng gặp nhau qua thông tin minh bạch: mức lương, địa điểm, hạn nộp.' },
    { icon: ShieldCheck, title: 'Hồ sơ nằm trong tay bạn', desc: 'Hồ sơ của bạn chỉ được gửi tới nhà tuyển dụng mà bạn chủ động ứng tuyển.' },
    { icon: Zap, title: 'Nộp nhanh, theo dõi dễ', desc: 'Ứng tuyển chỉ với vài thao tác và xem trạng thái đơn ngay trong tài khoản.' },
    { icon: MapPinned, title: 'Lọc theo nơi bạn muốn làm', desc: 'Tìm việc theo thành phố, ngành nghề, cấp bậc và hình thức làm việc.' },
];

const TEAM = [
    { name: 'Thái Đức Trí', role: 'Founder' },
    { name: 'Phạm Xuân Chiến', role: 'Founder' },
    { name: 'Nguyễn Bá Thế', role: 'Founder' },
    { name: 'Đoàn Hà Anh', role: 'Founder' },
    { name: 'Nguyễn Ngọc Sơn', role: 'Member' },
];

const About = () => {
    useDocumentTitle('Về JobHot');
    const { isLoggedIn } = useSession();

    return (
        <div className="mx-auto max-w-[1200px] px-4 pb-16 pt-8 md:px-12 md:pt-12">
            <h1 className="max-w-3xl text-[40px] leading-[1.15] sm:text-5xl lg:text-[64px]">
                Kết nối tài năng với <span className="text-ember-deep">cơ hội.</span>
            </h1>
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted">
                JobHot được lập ra với một mục tiêu đơn giản: giúp mỗi người tìm được công việc phù hợp và giúp mỗi doanh nghiệp tìm được người xứng đáng — nhanh, dễ và minh bạch.
            </p>

            <section aria-labelledby="values" className="mt-16">
                <h2 id="values" className="text-[32px] md:text-4xl">Giá trị chúng tôi theo đuổi</h2>
                <ul className="mt-6 grid gap-4 sm:grid-cols-2">
                    {VALUES.map(({ icon: Icon, title, desc }) => (
                        <li key={title} className="flex gap-4 rounded-card border border-line bg-surface p-6">
                            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-sunken"><Icon className="size-6" aria-hidden="true" /></span>
                            <div>
                                <h3 className="text-lg">{title}</h3>
                                <p className="mt-1 text-[15px] leading-relaxed text-muted">{desc}</p>
                            </div>
                        </li>
                    ))}
                </ul>
            </section>

            <section aria-labelledby="team" className="mt-16">
                <h2 id="team" className="text-[32px] md:text-4xl">Đội ngũ</h2>
                <ul className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                    {TEAM.map((member) => (
                        <li key={member.name} className="flex flex-col items-center rounded-card border border-line bg-surface p-5 text-center">
                            <Avatar name={member.name} size="lg" />
                            <p className="mt-3 text-[15px] font-bold leading-tight">{member.name}</p>
                            <Chip tone="sunken" className="mt-2">{member.role}</Chip>
                        </li>
                    ))}
                </ul>
            </section>

            {!isLoggedIn && (
                <section className="mt-16 flex flex-col justify-between gap-6 rounded-[32px] bg-band p-8 text-on-band sm:flex-row sm:items-center sm:p-10">
                    <div>
                        <h2 className="text-3xl">Sẵn sàng bắt đầu?</h2>
                        <p className="mt-2 text-on-band/85">Đăng ký miễn phí và xem những việc làm đang mở.</p>
                    </div>
                    <div className="flex flex-wrap gap-3">
                        <Button as={Link} to="/register" size="lg">Đăng ký</Button>
                        <Button as={Link} to="/contact" size="lg" variant="outline" className="border-on-band text-on-band hover:bg-on-band hover:text-band">Liên hệ</Button>
                    </div>
                </section>
            )}
        </div>
    );
};

export default About;
