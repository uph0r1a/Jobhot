import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import TermsEn from './TermsEn';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { LEGAL_DATE, operator } from '../lib/legal';

// SEC-20. Draft for legal review (TODO GO-07). It describes the service as it works today.
const RULES: Array<{ title: string; body: string }> = [
    {
        title: '1. Dịch vụ',
        body: `JobHot do ${operator.name} vận hành. JobHot kết nối người tìm việc với nhà tuyển dụng; JobHot không phải là bên tuyển dụng và không bảo đảm kết quả tuyển dụng hay thông tin do người dùng đăng.`,
    },
    {
        title: '2. Tài khoản',
        body: 'Bạn cung cấp thông tin chính xác, giữ bí mật mật khẩu và chịu trách nhiệm về hoạt động trong tài khoản. Bạn đủ tuổi theo quy định để tự giao kết (hoặc có người đại diện hợp pháp đồng ý). Chúng tôi có thể khóa tài khoản vi phạm điều khoản này.',
    },
    { title: '3. Người tìm việc', body: 'Bạn bảo đảm hồ sơ và CV là của bạn và đúng sự thật. Khi bạn ứng tuyển, hồ sơ được gửi tới nhà tuyển dụng của tin đó.' },
    {
        title: '4. Nhà tuyển dụng',
        body: 'Tin đăng phải thật, hợp pháp, không phân biệt đối xử và không thu phí ứng viên. Tin có thể được kiểm duyệt trước khi hiển thị và có thể bị gỡ. Bạn chỉ dùng hồ sơ ứng viên cho mục đích tuyển dụng tin đó và tuân thủ pháp luật về dữ liệu cá nhân.',
    },
    {
        title: '5. Hành vi bị cấm',
        body: 'Đăng nội dung sai sự thật, lừa đảo, vi phạm pháp luật hoặc quyền của người khác; thu thập dữ liệu hàng loạt; cố tình truy cập trái phép hoặc làm gián đoạn dịch vụ.',
    },
    { title: '6. Nội dung của bạn', body: 'Bạn giữ quyền với nội dung của mình và cho phép JobHot lưu trữ, hiển thị và chuyển nội dung đó trong phạm vi cần thiết để vận hành dịch vụ.' },
    {
        title: '7. Giới hạn trách nhiệm',
        body: 'Dịch vụ được cung cấp trên cơ sở sẵn có. Trong phạm vi pháp luật cho phép, JobHot không chịu trách nhiệm về thiệt hại gián tiếp phát sinh từ việc sử dụng dịch vụ hoặc từ nội dung do người dùng đăng.',
    },
    { title: '8. Chấm dứt', body: 'Bạn có thể yêu cầu xóa tài khoản bất cứ lúc nào theo Chính sách quyền riêng tư. Chúng tôi có thể chấm dứt dịch vụ với tài khoản vi phạm.' },
    { title: '9. Luật áp dụng', body: 'Điều khoản này chịu sự điều chỉnh của pháp luật Việt Nam. Tranh chấp được giải quyết thương lượng; nếu không được thì tại Tòa án có thẩm quyền tại Việt Nam.' },
];

const Terms = () => {
    const { i18n } = useTranslation();
    const english = i18n.language === 'en';
    useDocumentTitle(english ? 'Terms of use' : 'Điều khoản sử dụng');
    if (english) return <TermsEn />;

    return (
        <article className="mx-auto max-w-reading px-4 pb-20 pt-10 md:pt-14">
            <h1 className="text-4xl md:text-5xl">Điều khoản sử dụng</h1>
            <p className="mt-2 text-sm text-muted">
                Phiên bản ngày {LEGAL_DATE}. Đơn vị vận hành: {operator.name}, {operator.address}. Liên hệ: {operator.privacyEmail}.
            </p>
            {RULES.map((rule) => (
                <section key={rule.title} className="mt-8">
                    <h2 className="text-2xl">{rule.title}</h2>
                    <p className="mt-2">{rule.body}</p>
                </section>
            ))}
            <p className="mt-10 text-sm text-muted">
                Cách chúng tôi xử lý dữ liệu cá nhân:{' '}
                <Link to="/privacy" className="font-bold text-ember-deep underline">
                    Chính sách quyền riêng tư
                </Link>
                .
            </p>
        </article>
    );
};

export default Terms;
