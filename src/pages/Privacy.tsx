import { Link } from 'react-router-dom';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { LEGAL_DATE, operator } from '../lib/legal';

// SEC-20. This text describes only what the system really does (data inventory taken from the database schema and the browser storage keys).
// Draft for legal review: it must be read by a Vietnamese lawyer before launch (TODO GO-07). When the system changes, change the text and LEGAL_VERSION.
const PRIVACY_DATA = [
    { title: 'Tài khoản', body: 'Họ tên, email, mật khẩu (chỉ lưu dạng băm, không lưu mật khẩu gốc), loại tài khoản, ảnh đại diện.' },
    {
        title: 'Hồ sơ người tìm việc',
        body: 'Ngành nghề, số điện thoại, ngày sinh, giới tính, địa chỉ, vị trí, kinh nghiệm, kỹ năng, giới thiệu bản thân, học vấn, website và tệp CV, nếu bạn tự điền hoặc tải lên.',
    },
    { title: 'Hồ sơ nhà tuyển dụng', body: 'Tên công ty, quy mô, ngành và website, cùng các tin tuyển dụng bạn đăng.' },
    { title: 'Ứng tuyển và việc đã lưu', body: 'Các đơn bạn đã nộp (kèm trạng thái) và danh sách việc làm bạn đã lưu.' },
    { title: 'Tin nhắn ứng tuyển', body: 'Nội dung, người gửi, thời gian gửi và trạng thái đã đọc được lưu theo đơn ứng tuyển để ứng viên và nhà tuyển dụng trao đổi với nhau.' },
    { title: 'Liên hệ và đánh giá', body: 'Nội dung bạn gửi qua biểu mẫu liên hệ (tên, email, tin nhắn) hoặc đánh giá trang (điểm, nhận xét), kèm địa chỉ IP lúc gửi để chống lạm dụng.' },
    { title: 'Đặt lại mật khẩu', body: 'Email, mã xác nhận (chỉ lưu dạng băm) và số lần thử.' },
    { title: 'Nhật ký quản trị', body: 'Các thao tác quản trị trên tài khoản và tin đăng, để kiểm soát và truy vết.' },
    {
        title: 'Bộ nhớ trình duyệt',
        body: 'Phiên đăng nhập nằm trong một cookie HttpOnly do máy chủ JobHot đặt; trang web không đọc được cookie này, và nó chỉ dùng để đăng nhập, không phải cookie quảng cáo. Trong localStorage trình duyệt chỉ giữ hai dấu hiệu không nhạy cảm: lựa chọn "ghi nhớ đăng nhập" và việc bạn đã đăng nhập. Tên, email, vai trò và ảnh chỉ nằm trong bộ nhớ của trang và được lấy lại từ máy chủ mỗi khi bạn mở trang. JobHot không dùng cookie quảng cáo và không có công cụ phân tích bên thứ ba.',
    },
    {
        title: 'Báo cáo lỗi trình duyệt (tuỳ chọn)',
        body: 'Chỉ khi bạn bấm "Cho phép báo cáo lỗi" trong thông báo quyền riêng tư: khi trang gặp lỗi, trình duyệt gửi đến máy chủ của JobHot thông báo lỗi, loại lỗi, đường dẫn trang (không kèm tham số hay mã số) và vị trí lỗi trong mã. Không gửi cookie, nội dung biểu mẫu, email hay tên của bạn. Mặc định là TẮT; bạn đổi lựa chọn bất cứ lúc nào ở "Cài đặt riêng tư" cuối trang. Lựa chọn được ghi nhớ trong localStorage (khoá jobhot.consent, kèm ngày chọn).',
    },
];

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section className="mt-10">
        <h2 className="text-2xl">{title}</h2>
        <div className="mt-3 flex flex-col gap-3">{children}</div>
    </section>
);

const Privacy = () => {
    useDocumentTitle('Chính sách quyền riêng tư');

    return (
        <article className="mx-auto max-w-reading px-4 pb-20 pt-10 md:pt-14">
            <h1 className="text-4xl md:text-5xl">Chính sách quyền riêng tư</h1>
            <p className="mt-2 text-sm text-muted">
                Phiên bản ngày {LEGAL_DATE}. Chính sách này áp dụng cho dữ liệu cá nhân xử lý theo Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 và Nghị định 356/2025/NĐ-CP.
            </p>

            <Section title="1. Ai chịu trách nhiệm">
                <p>
                    Đơn vị kiểm soát và xử lý dữ liệu: <strong>{operator.name}</strong>, địa chỉ {operator.address}. Mọi yêu cầu về dữ liệu cá nhân gửi tới{' '}
                    <a className="font-bold text-ember-deep underline" href={`mailto:${operator.privacyEmail}`}>
                        {operator.privacyEmail}
                    </a>
                    .
                </p>
            </Section>

            <Section title="2. Chúng tôi thu thập những gì">
                <ul className="flex flex-col gap-3">
                    {PRIVACY_DATA.map((item) => (
                        <li key={item.title}>
                            <strong>{item.title}.</strong> {item.body}
                        </li>
                    ))}
                </ul>
                <p>
                    Một số thông tin hồ sơ (số điện thoại, ngày sinh, địa chỉ, CV) có thể là thông tin cá nhân nhạy cảm hoặc làm lộ danh tính. Bạn không bắt buộc phải điền; chỉ điền khi bạn muốn nhà
                    tuyển dụng thấy.
                </p>
            </Section>

            <Section title="3. Mục đích và căn cứ">
                <p>
                    Chúng tôi xử lý dữ liệu để tạo và bảo vệ tài khoản, hiển thị hồ sơ và tin tuyển dụng, chuyển đơn ứng tuyển tới đúng nhà tuyển dụng, gửi email dịch vụ (chào mừng, mã đặt lại mật
                    khẩu), trả lời liên hệ, chống lạm dụng và đáp ứng nghĩa vụ pháp lý. Căn cứ chính là sự đồng ý của bạn khi đăng ký, hợp đồng sử dụng dịch vụ và lợi ích hợp pháp về an toàn hệ thống.
                </p>
                <p>Hồ sơ và CV của bạn chỉ được gửi tới nhà tuyển dụng khi bạn chủ động ứng tuyển vào tin của họ.</p>
            </Section>

            <Section title="4. Ai nhận dữ liệu">
                <p>
                    Nhà tuyển dụng nhận hồ sơ khi bạn ứng tuyển. Nhà cung cấp hạ tầng máy chủ và dịch vụ gửi email xử lý dữ liệu theo chỉ dẫn của chúng tôi. Chúng tôi không bán dữ liệu cá nhân. Chúng
                    tôi chỉ cung cấp cho cơ quan nhà nước khi có yêu cầu hợp pháp.
                </p>
            </Section>

            <Section title="5. Thời gian lưu trữ">
                <p>Tin nhắn ứng tuyển được lưu cùng đơn và bị xóa khi đơn hoặc tài khoản của một trong hai bên bị xóa vĩnh viễn. Rút đơn sẽ ẩn cuộc trò chuyện nhưng không xóa tin nhắn.</p>
                <p>
                    Dữ liệu tài khoản và hồ sơ được lưu đến khi bạn yêu cầu xóa. Địa chỉ IP gắn với tin nhắn liên hệ và đánh giá được xóa sau 12 tháng (nội dung tin nhắn hoặc đánh giá vẫn giữ). Yêu
                    cầu đặt lại mật khẩu được xóa sau 30 ngày. Bằng chứng bạn đã đồng ý (phiên bản văn bản và thời điểm) được giữ cùng tài khoản. Bản sao lưu cơ sở dữ liệu có thể còn chứa dữ liệu đã
                    xóa cho đến khi bản sao lưu đó hết hạn luân phiên.
                </p>
            </Section>

            <Section title="6. Quyền của bạn">
                <p>
                    Bạn có quyền được biết, đồng ý hoặc rút lại sự đồng ý, truy cập, chỉnh sửa, xóa, hạn chế xử lý, phản đối, yêu cầu cung cấp bản sao dữ liệu và khiếu nại. Bạn tự chỉnh sửa phần lớn
                    thông tin trong trang{' '}
                    <Link to="/account" className="font-bold text-ember-deep underline">
                        Tài khoản
                    </Link>
                    .
                </p>
                <p>
                    Để xem bản sao, xóa tài khoản hoặc rút lại sự đồng ý, hãy gửi email tới địa chỉ ở mục 1 từ chính email đăng ký. Hiện các yêu cầu này được người quản trị xử lý thủ công; chúng tôi
                    phản hồi trong thời hạn luật định. Rút lại sự đồng ý không ảnh hưởng đến việc xử lý đã thực hiện trước đó, nhưng chúng tôi sẽ không thể tiếp tục cung cấp tài khoản.
                </p>
            </Section>

            <Section title="7. Bảo mật">
                <p>
                    Mật khẩu được băm, kết nối dùng HTTPS, phiên đăng nhập có thể bị thu hồi khi đổi mật khẩu, và quyền truy cập quản trị được ghi nhật ký. Không hệ thống nào an toàn tuyệt đối; nếu
                    xảy ra sự cố ảnh hưởng đến dữ liệu của bạn, chúng tôi sẽ thông báo theo quy định.
                </p>
            </Section>

            <Section title="8. Thay đổi chính sách">
                <p>Khi nội dung thay đổi, chúng tôi đổi ngày phiên bản ở đầu trang. Với thay đổi quan trọng, chúng tôi sẽ xin bạn đồng ý lại.</p>
            </Section>

            <p className="mt-10 text-sm text-muted">
                Xem thêm{' '}
                <Link to="/terms" className="font-bold text-ember-deep underline">
                    Điều khoản sử dụng
                </Link>
                .
            </p>
        </article>
    );
};

export default Privacy;
