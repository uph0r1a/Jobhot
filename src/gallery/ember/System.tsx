import { useState } from 'react';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { pages, type Page, type Go, type Notify } from './data';
function Password() {
    const [visible, show] = useState(false);
    return (
        <label>
            Mật khẩu (ít nhất 8 ký tự)
            <span className="password">
                <input type={visible ? 'text' : 'password'} autoComplete="off" required minLength={8} />
                <button type="button" aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} onClick={() => show(!visible)}>
                    {visible ? <EyeOff /> : <Eye />}
                </button>
            </span>
        </label>
    );
}
export default function System({ page, go, notify }: { page: Page; go: Go; notify: Notify }) {
    const [step, next] = useState(0),
        [role, choose] = useState('Ứng viên'),
        [email, change] = useState(''),
        [code, setCode] = useState(''),
        [invalid, error] = useState(false),
        [consent, allow] = useState(() => localStorage.getItem('ember-consent') === 'yes');
    const forgot = page === 'forgot',
        register = page === 'register';
    function consentTo(value: boolean) {
        localStorage.setItem('ember-consent', value ? 'yes' : 'no');
        notify('Đã lưu lựa chọn');
        go('applications');
    }
    if (page === '403' || page === '404' || page === '500')
        return (
            <div className="center system">
                <strong className="number">{page}</strong>
                <h1>{pages[page]}</h1>
                <p>
                    {page === '403'
                        ? 'Hãy đăng nhập bằng tài khoản được cấp quyền.'
                        : page === '404'
                          ? 'Đường dẫn không đúng hoặc trang đã được chuyển đi.'
                          : 'Không thể xử lý yêu cầu lúc này. Vui lòng thử lại.'}
                </p>
                <button type="button" className="btn primary" onClick={() => go(page === '403' ? 'login' : 'applications')}>
                    {page === '403' ? 'Đăng nhập' : page === '500' ? 'Thử lại' : 'Về việc làm của tôi'}
                </button>
            </div>
        );
    if (page === 'cookies' || page === 'terms' || page === 'privacy')
        return (
            <section className="panel form system">
                <h1>{pages[page]}</h1>
                {page === 'cookies' ? (
                    <>
                        <p>Chọn cách lưu tùy chọn trên thiết bị này. Bạn có thể thay đổi bất kỳ lúc nào.</p>
                        <label className="line">
                            <input type="checkbox" checked disabled readOnly />
                            Cần thiết · luôn bật
                        </label>
                        <label className="line">
                            <input type="checkbox" checked={consent} onChange={(e) => allow(e.target.checked)} />
                            Cho phép phân tích sử dụng
                        </label>
                        <p>Bản mẫu không cài công cụ theo dõi.</p>
                        <button type="button" className="btn primary" onClick={() => consentTo(consent)}>
                            Lưu lựa chọn
                        </button>
                        <button type="button" className="btn" onClick={() => consentTo(false)}>
                            Chỉ dùng cookie cần thiết
                        </button>
                    </>
                ) : page === 'privacy' ? (
                    <>
                        <h3>Dữ liệu trong bản mẫu</h3>
                        <p>Hồ sơ, tên CV và đơn mẫu chỉ tồn tại trong bộ nhớ trang. Tải lại trang để xóa thay đổi. Không sử dụng thông tin cá nhân thật.</p>
                        <h3>Lưu trữ trên thiết bị</h3>
                        <p>Giao diện và lựa chọn cookie được lưu trong trình duyệt. Xóa dữ liệu trang để đặt lại.</p>
                        <button type="button" className="link" onClick={() => go('cookies')}>
                            Tùy chọn cookie
                        </button>
                    </>
                ) : (
                    <>
                        <h3>Phạm vi sử dụng</h3>
                        <p>Đây là bản mẫu thiết kế JobHot. Các tin tuyển dụng và hồ sơ chỉ dùng để minh họa, không phải đề nghị tuyển dụng.</p>
                        <h3>Tài khoản và ứng tuyển</h3>
                        <p>Không nhập mật khẩu thật hoặc thông tin nhạy cảm. Bản mẫu không tạo tài khoản hay gửi hồ sơ tới nhà tuyển dụng.</p>
                        <button type="button" className="link" onClick={() => go('privacy')}>
                            Quyền riêng tư
                        </button>
                    </>
                )}
                <button type="button" className="btn" onClick={() => go('applications')}>
                    Về việc làm của tôi
                </button>
            </section>
        );
    const steps = forgot ? ['Email', 'Mã OTP', 'Mật khẩu mới'] : ['Vai trò', 'Thông tin', 'Mật khẩu'];
    return (
        <section className="panel form system">
            <h1>{pages[page]}</h1>
            <p>Bản mẫu tương tác · Không nhập mật khẩu thật.</p>
            {(forgot || register) && (
                <div className="progress">
                    {steps.map((s, i) => (
                        <span key={s} aria-current={i === step ? 'step' : undefined}>
                            {i + 1}. {s}
                        </span>
                    ))}
                </div>
            )}
            <form
                key={step}
                className="form"
                onSubmit={(e) => {
                    e.preventDefault();
                    if (forgot && step === 1 && code !== '123456') {
                        error(true);
                        return;
                    }
                    if ((register || forgot) && step < 2) {
                        next(step + 1);
                        return;
                    }
                    notify(forgot ? 'Đã hoàn tất đặt lại mật khẩu mẫu' : 'Đã mở tài khoản mẫu');
                    go(forgot ? 'login' : role === 'Ứng viên' ? 'applications' : 'employer');
                }}
            >
                {register &&
                    step === 0 &&
                    steps &&
                    ['Ứng viên', 'Nhà tuyển dụng'].map((r) => (
                        <label className="btn" key={r}>
                            <input type="radio" name="role" checked={r === role} onChange={() => choose(r)} />
                            {r}
                        </label>
                    ))}
                {register && step === 1 && (
                    <label>
                        {role === 'Ứng viên' ? 'Họ và tên' : 'Tên công ty'}
                        <input required />
                    </label>
                )}
                {(page === 'login' || (register && step === 1) || (forgot && !step)) && (
                    <label>
                        Email
                        <input type="email" placeholder="ban@example.com" required value={email} onChange={(e) => change(e.target.value)} />
                    </label>
                )}
                {forgot && step === 1 && (
                    <>
                        <p>Xác minh {email} · Mã mẫu: 123456</p>
                        <label>
                            Mã OTP
                            <input
                                required
                                inputMode="numeric"
                                maxLength={6}
                                value={code}
                                onChange={(e) => {
                                    setCode(e.target.value);
                                    error(false);
                                }}
                            />
                        </label>
                        {invalid && (
                            <p className="danger" role="alert">
                                Mã chưa đúng. Hãy nhập lại.
                            </p>
                        )}
                        <button
                            type="button"
                            className="link"
                            onClick={() => {
                                setCode('');
                                error(false);
                                notify('Mã mẫu: 123456');
                            }}
                        >
                            Gửi lại mã
                        </button>
                    </>
                )}
                {(page === 'login' || step === 2) && <Password />}
                {register && step === 2 && (
                    <label className="line">
                        <input required type="checkbox" />
                        Tôi đồng ý với điều khoản sử dụng
                    </label>
                )}
                {page === 'login' && (
                    <button type="button" className="link" onClick={() => go('forgot')}>
                        Quên mật khẩu?
                    </button>
                )}
                <button type="submit" className="btn primary" disabled={forgot && step === 1 && code.length !== 6}>
                    {page === 'login' ? 'Đăng nhập' : step < 2 ? 'Tiếp tục' : forgot ? 'Đặt lại mật khẩu' : 'Tạo tài khoản'}
                </button>
            </form>
            {step > 0 && (
                <button type="button" className="btn" onClick={() => next(step - 1)}>
                    <ArrowLeft />
                    Quay lại
                </button>
            )}
            <button type="button" className="link" onClick={() => go(page === 'login' ? 'register' : 'login')}>
                {page === 'login' ? 'Chưa có tài khoản? Đăng ký' : 'Trở về đăng nhập'}
            </button>
        </section>
    );
}
