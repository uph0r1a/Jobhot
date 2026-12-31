import { useState, type ReactNode } from 'react';
import { Briefcase, Inbox, Users } from 'lucide-react';
import Avatar from '../components/ui/Avatar';
import Button, { type ButtonSize, type ButtonVariant } from '../components/ui/Button';
import Chip, { type ChipTone } from '../components/ui/Chip';
import Breadcrumb from '../components/ui/Breadcrumb';
import Card from '../components/ui/Card';
import Combobox from '../components/ui/Combobox';
import DropdownMenu from '../components/ui/DropdownMenu';
import FileDropzone from '../components/ui/FileDropzone';
import Pagination from '../components/ui/Pagination';
import RadioGroup from '../components/ui/RadioGroup';
import Stepper from '../components/ui/Stepper';
import Switch from '../components/ui/Switch';
import Tabs from '../components/ui/Tabs';
import Tooltip from '../components/ui/Tooltip';
import { SortTh, TableWrap as LibraryTable, Td as LibraryTd } from '../components/ui/Table';
import CompanyAvatar from '../components/ui/CompanyAvatar';
import Dialog from '../components/ui/Dialog';
import { Checkbox, DenseInput, DenseSelect, SelectField, TextArea, TextField } from '../components/ui/Field';
import Logo from '../components/ui/Logo';
import { AuthResult } from '../components/layout/AuthLayout';
import OtpInput from '../components/ui/OtpInput';
import RichText from '../components/ui/RichText';
import { PasswordField, PasswordStrength } from '../components/ui/PasswordField';
import SocialSignIn from '../components/ui/SocialSignIn';
import SkipLink from '../components/ui/SkipLink';
import SystemPage from '../components/ui/SystemPage';
import { ToastProvider, useToast } from '../components/ui/Toast';
import Skeleton, { JobCardSkeleton, JobListSkeleton } from '../components/ui/Skeleton';
import { EmptyState, ErrorState, Notice } from '../components/ui/States';
import { BarRow, ConfirmDialog, FilterPills, LinkButton, PageHead, Panel, StatCard, TableWrap, Td, Th } from '../components/dashboard/kit';
import JobCard from '../components/jobs/JobCard';
import SearchBar from '../components/jobs/SearchBar';
import type { Job } from '../types/api';

// UI-18. Every component of the library in its states, one `<section data-case="...">` per component: scripts/visual-check.py photographs each section in the light and dark theme
// at desktop and phone width and compares it with the committed baseline (tests/visual/baselines). Nothing here is random or time-dependent: the test pins the browser clock to
// FROZEN_NOW (2026-12-17 08:00), so "Còn n ngày" and "Mới" are stable. Dialogs are modal (top layer), so they are shown alone with `?modal=<id>` and photographed as themselves.
// Add a component: add a case here and run `python3 scripts/visual-check.py --update`; scripts/visual.test.ts fails when a component file of the library has no case.

export const MODALS = ['dialog-center', 'dialog-sheet', 'dialog-drawer', 'confirm-dialog'] as const;

const noop = () => undefined;

const ToastDemo = () => {
    const toast = useToast();
    return (
        <Row>
            <Button onClick={() => toast('Đã lưu thay đổi.')}>Hiện thông báo thành công</Button>
            <Button variant="secondary" onClick={() => toast('Không lưu được. Thử lại sau.', 'error')}>
                Hiện thông báo lỗi
            </Button>
        </Row>
    );
};

// A 2-colour image as a data URI: the image paths of the avatars render without a network.
const PICTURE =
    "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'><rect width='64' height='64' fill='%23C2410C'/><circle cx='32' cy='26' r='12' fill='%23FFF8F0'/><rect x='12' y='42' width='40' height='22' rx='11' fill='%23FFF8F0'/></svg>";

const JOB: Job = {
    id: 1,
    title: 'Lập trình viên Front-end React',
    company: 'Công ty TNHH Công nghệ Sao Mai',
    location: 'Hà Nội',
    work_type: 'Toàn thời gian',
    salary: '15 - 25 triệu',
    deadline: '2026-12-30',
    created_at: '2026-12-16 09:00:00',
};
const JOBS: Job[] = [
    JOB,
    {
        ...JOB,
        id: 2,
        title: 'Nhân viên kinh doanh',
        company: 'Tập đoàn Phương Nam',
        location: 'Hồ Chí Minh',
        work_type: 'Bán thời gian',
        salary: undefined,
        deadline: '2026-12-10',
        created_at: '2026-11-01 09:00:00',
    },
    {
        ...JOB,
        id: 3,
        title: 'Chuyên viên phân tích dữ liệu cấp cao phụ trách báo cáo quản trị và dự báo kinh doanh toàn khu vực châu Á - Thái Bình Dương',
        company: 'Ngân hàng TMCP Đại Dương',
        location: undefined,
        logo: PICTURE,
        created_at: '2026-10-01 09:00:00',
    },
];

const Case = ({ id, title, focus = false, children }: { id: string; title: string; focus?: boolean; children: ReactNode }) => (
    <section data-case={id} data-focus={focus || undefined} className="flex flex-col gap-4 rounded-card bg-cream p-4">
        <h2 className="font-sans text-xs font-bold uppercase tracking-wide text-muted">{title}</h2>
        {children}
    </section>
);

const OtpDemo = ({ initial, error }: { initial: string; error?: string }) => {
    const [value, setValue] = useState(initial);
    return <OtpInput value={value} onChange={setValue} error={error} />;
};

const Row = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-center gap-3">{children}</div>;

const VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'soft', 'ghost', 'danger', 'dangerSoft'];
const SIZES: ButtonSize[] = ['sm', 'md', 'lg'];
const TONES: ChipTone[] = ['neutral', 'sunken', 'ember', 'warn', 'success', 'danger', 'info'];

const Cases = () => (
    <>
        <Case id="button" title="Button: variants, sizes, states" focus>
            <Row>
                {VARIANTS.map((variant, index) => (
                    <Button key={variant} variant={variant} data-focus-target={index === 0 ? '' : undefined}>
                        {variant}
                    </Button>
                ))}
            </Row>
            <Row>
                {SIZES.map((size) => (
                    <Button key={size} size={size} variant="soft">
                        {size}
                    </Button>
                ))}
                <Button size="icon" variant="secondary" aria-label="Thêm">
                    <Briefcase className="size-6" aria-hidden="true" />
                </Button>
            </Row>
            <Row>
                <Button disabled>disabled</Button>
                <Button loading>loading</Button>
                <Button variant="secondary" disabled>
                    disabled
                </Button>
            </Row>
            <Button block>block</Button>
        </Case>

        <Case id="chip" title="Chip: tones">
            <Row>
                {TONES.map((tone) => (
                    <Chip key={tone} tone={tone}>
                        {tone}
                    </Chip>
                ))}
            </Row>
        </Case>

        <Case id="avatar" title="Avatar and CompanyAvatar">
            <Row>
                <Avatar name="Nguyễn Văn An" size="sm" />
                <Avatar name="Nguyễn Văn An" size="md" />
                <Avatar name="Trần Thị Bình" size="lg" />
                <Avatar name="Lê Hoàng" size="xl" />
                <Avatar name="Ảnh" src={PICTURE} size="lg" />
            </Row>
            <Row>
                <CompanyAvatar name="Sao Mai" size="sm" />
                <CompanyAvatar name="Đại Dương" size="md" />
                <CompanyAvatar name="Phương Nam" size="lg" />
                <CompanyAvatar name="Logo" logo={PICTURE} size="lg" />
            </Row>
        </Case>

        <Case id="logo" title="Logo">
            <Row>
                <Logo />
                <Logo textClassName="text-4xl" />
            </Row>
            <div className="rounded-card bg-band p-4">
                <Logo onDark />
            </div>
        </Case>

        <Case id="skip-link" title="SkipLink: invisible until it has the keyboard focus" focus>
            <div className="relative h-14">
                <SkipLink />
            </div>
        </Case>

        <Case id="skeleton" title="Skeleton, JobCardSkeleton, JobListSkeleton">
            <Skeleton className="h-6 w-48" />
            <JobCardSkeleton />
            <JobListSkeleton count={2} />
        </Case>

        <Case id="states" title="EmptyState, ErrorState, Notice">
            <EmptyState icon={Inbox} title="Chưa có việc làm nào" action={<Button variant="secondary">Xem tất cả việc làm</Button>}>
                Hãy thử bỏ bớt bộ lọc hoặc tìm với từ khoá khác.
            </EmptyState>
            <ErrorState message="Không tải được danh sách việc làm. Kiểm tra kết nối rồi thử lại." onRetry={noop} />
            <Notice tone="danger">Email hoặc mật khẩu không đúng.</Notice>
            <Notice tone="success">Đã lưu thay đổi.</Notice>
            <Notice tone="warn">Tin tuyển dụng sắp hết hạn.</Notice>
            <Notice tone="info">Bạn có 2 tin nhắn mới.</Notice>
        </Case>

        <Case id="field" title="TextField, SelectField, TextArea, Checkbox, Dense controls" focus>
            <TextField label="Họ và tên" placeholder="Nguyễn Văn An" data-focus-target="" />
            <TextField label="Email" hint="Chúng tôi không chia sẻ email của bạn." defaultValue="an@example.com" required />
            <TextField label="Số điện thoại" error="Số điện thoại không hợp lệ." defaultValue="09123" />
            <TextField label="Công ty" disabled defaultValue="Không thể sửa" optional />
            <SelectField label="Thành phố" defaultValue="hn">
                <option value="hn">Hà Nội</option>
                <option value="hcm">Hồ Chí Minh</option>
            </SelectField>
            <TextArea label="Giới thiệu" placeholder="Vài dòng về bạn" defaultValue={'Dòng một.\nDòng hai.'} />
            <Row>
                <Checkbox label="Ghi nhớ tôi" defaultChecked />
                <Checkbox label="Nhận thông báo" />
            </Row>
            <Checkbox label="Đồng ý với điều khoản" error="Vui lòng đồng ý để tạo tài khoản." />
            <Row>
                <DenseInput placeholder="Tìm kiếm" className="max-w-48" />
                <DenseSelect className="w-40">
                    <option>Tất cả</option>
                </DenseSelect>
            </Row>
        </Case>

        {/* The messages float in a fixed corner of the screen, so the photo holds the trigger; press it to see one. */}
        <Case id="toast" title="Toast">
            <ToastProvider>
                <ToastDemo />
            </ToastProvider>
        </Case>

        <Case id="password" title="PasswordField and PasswordStrength">
            <PasswordField label="Mật khẩu" defaultValue="abc" />
            <PasswordStrength password="abc" />
            <PasswordStrength password="abcdefgh" />
            <PasswordStrength password="Abcdefg1" />
            <PasswordStrength password="Abcdef1!" />
        </Case>

        <Case id="dashboard-kit" title="Dashboard kit: PageHead, Panel, StatCard, FilterPills, Table, BarRow, LinkButton">
            <PageHead title="Tổng quan" sub="Cập nhật 17/12/2026" action={<Button size="sm">Đăng tin mới</Button>} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <StatCard label="Tin đang tuyển" value={12} icon={Briefcase} />
                <StatCard label="Ứng viên" value={1280} icon={Users} />
                <StatCard label="Chưa có dữ liệu" icon={Inbox} />
            </div>
            <Panel title="Theo ngành" action={<LinkButton>Xem tất cả</LinkButton>}>
                <BarRow label="Công nghệ thông tin" value={42} max={60} />
                <BarRow label="Kinh doanh" value={18} max={60} />
                <BarRow label="Kế toán - Kiểm toán và dịch vụ tài chính" value={6} max={60} />
            </Panel>
            <FilterPills
                label="Trạng thái"
                value="active"
                onChange={noop}
                options={[
                    { value: 'all', label: 'Tất cả', count: 30 },
                    { value: 'active', label: 'Đang tuyển', count: 12 },
                    { value: 'closed', label: 'Đã đóng' },
                ]}
            />
            <TableWrap>
                <thead>
                    <tr>
                        <Th>Vị trí</Th>
                        <Th>Ứng viên</Th>
                        <Th>Hạn nộp</Th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <Td>Lập trình viên</Td>
                        <Td className="tnum">24</Td>
                        <Td>30/12/2026</Td>
                    </tr>
                    <tr>
                        <Td>Kế toán trưởng</Td>
                        <Td className="tnum">7</Td>
                        <Td>10/12/2026</Td>
                    </tr>
                </tbody>
            </TableWrap>
        </Case>

        <Case id="card" title="Card">
            <Card
                title="Hồ sơ của bạn"
                action={
                    <Button size="sm" variant="soft">
                        Sửa
                    </Button>
                }
            >
                <p className="text-sm text-muted">Nội dung của thẻ.</p>
            </Card>
        </Case>

        <Case id="table" title="Table: sortable header">
            <LibraryTable>
                <thead>
                    <tr>
                        <SortTh column="title" sort="title" onSort={noop}>
                            Tiêu đề
                        </SortTh>
                        <SortTh column="created" sort="title" onSort={noop}>
                            Ngày đăng
                        </SortTh>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <LibraryTd>Kế toán trưởng</LibraryTd>
                        <LibraryTd>1/12/2026</LibraryTd>
                    </tr>
                </tbody>
            </LibraryTable>
        </Case>

        <Case id="pagination" title="Pagination">
            <Pagination page={2} pageSize={10} total={45} onPage={noop} />
        </Case>

        <Case id="breadcrumb" title="Breadcrumb">
            <Breadcrumb items={[{ label: 'Trang chủ', to: '/' }, { label: 'Việc làm', to: '/jobs' }, { label: 'Kế toán trưởng' }]} />
        </Case>

        <Case id="tabs" title="Tabs">
            <Tabs
                label="Hồ sơ"
                tabs={[
                    { value: 'info', label: 'Thông tin', content: 'Thông tin cá nhân' },
                    { value: 'cv', label: 'CV', content: 'CV của bạn' },
                ]}
            />
        </Case>

        <Case id="stepper" title="Stepper">
            <Stepper label="Đăng tin" steps={['Thông tin', 'Mô tả', 'Xem lại']} current={1} />
        </Case>

        <Case id="choices" title="Switch and RadioGroup">
            <Switch label="Gửi e-mail" checked onCheckedChange={noop} />
            <Switch label="Đang tắt" checked={false} onCheckedChange={noop} disabled />
            <RadioGroup
                legend="Hình thức"
                defaultValue="full"
                options={[
                    { value: 'full', label: 'Toàn thời gian' },
                    { value: 'part', label: 'Bán thời gian' },
                ]}
            />
        </Case>

        <Case id="combobox" title="Combobox">
            <Combobox label="Tỉnh thành" options={['Hà Nội', 'Đà Nẵng', 'TP. Hồ Chí Minh']} value="Đà Nẵng" onChange={noop} />
        </Case>

        <Case id="overlays" title="DropdownMenu and Tooltip">
            <Row>
                <DropdownMenu
                    trigger={<Button variant="secondary">Thao tác</Button>}
                    items={[
                        { label: 'Sửa', onSelect: noop },
                        { label: 'Xoá', onSelect: noop, danger: true },
                    ]}
                />
                <Tooltip content="Lưu việc làm này">
                    <Button variant="soft">Lưu</Button>
                </Tooltip>
            </Row>
        </Case>

        <Case id="dropzone" title="FileDropzone">
            <FileDropzone label="Kéo CV vào đây hoặc bấm để chọn" hint="PDF, DOC, DOCX tối đa 5 MB" accept=".pdf,.doc,.docx" maxBytes={5_000_000} onFile={noop} />
        </Case>

        <Case id="rich-text" title="RichText: the formatting of a job post">
            <RichText className="reading" text={'Mô tả với **chữ đậm** và _chữ nghiêng_.\nDòng thứ hai.\n\n- Một gạch đầu dòng\n- **Gạch** thứ hai\n\n1. Bước một\n2. Bước hai'} />
        </Case>

        <Case id="system-page" title="SystemPage: 404 (the 403, 500 and 503 pages use the same frame)">
            <SystemPage
                code="404"
                title="Không tìm thấy trang"
                noindex={false}
                actions={
                    <>
                        <Button size="lg">Về trang chủ</Button>
                        <Button size="lg" variant="secondary">
                            Xem việc làm
                        </Button>
                    </>
                }
            >
                Địa chỉ này không tồn tại hoặc đã được chuyển đi.
            </SystemPage>
        </Case>

        <Case id="job-card" title="JobCard: new, expired without salary, long title with logo, saved">
            <JobCard job={JOBS[0] as Job} />
            <JobCard job={JOBS[1] as Job} />
            <JobCard job={JOBS[2] as Job} saved />
        </Case>

        <Case id="search-bar" title="SearchBar: empty, filled, keyword only on phones" focus>
            <SearchBar keyword="" location="" onKeywordChange={noop} onLocationChange={noop} onSubmit={noop} />
            <SearchBar keyword="Kế toán" location="Hà Nội" onKeywordChange={noop} onLocationChange={noop} onSubmit={noop} hideLocationOnMobile />
        </Case>

        <Case id="otp" title="OtpInput: empty, part-filled, complete with an error">
            <OtpDemo initial="" />
            <OtpDemo initial="123" />
            <OtpDemo initial="123456" error="Mã OTP không đúng hoặc đã hết hạn." />
        </Case>

        <Case id="social-signin" title="SocialSignIn: two providers, then the register wording">
            <SocialSignIn providers={['google', 'zalo']} />
            <SocialSignIn providers={['facebook']} verb="Đăng ký với" />
        </Case>

        <Case id="auth-result" title="AuthResult: success, failure">
            <AuthResult
                tone="success"
                title="Đặt lại thành công"
                actions={
                    <Button size="lg" block>
                        Đăng nhập
                    </Button>
                }
            >
                Mật khẩu đã được cập nhật.
            </AuthResult>
            <AuthResult
                tone="failure"
                title="Phiên đặt lại đã hết hạn"
                actions={
                    <Button size="lg" block>
                        Nhận mã mới
                    </Button>
                }
            >
                Hãy yêu cầu mã mới để tiếp tục.
            </AuthResult>
        </Case>
    </>
);

const Modal = ({ id }: { id: string }) => {
    switch (id) {
        case 'dialog-center':
            return (
                <Dialog title="Cập nhật hồ sơ" description="Thông tin này hiển thị với nhà tuyển dụng." onClose={noop}>
                    <TextField label="Họ và tên" defaultValue="Nguyễn Văn An" />
                    <div className="mt-6 flex justify-end gap-3">
                        <Button variant="secondary">Hủy</Button>
                        <Button>Lưu</Button>
                    </div>
                </Dialog>
            );
        case 'dialog-sheet':
            return (
                <Dialog variant="sheet" title="Bộ lọc" onClose={noop}>
                    <SelectField label="Cấp bậc" defaultValue="junior">
                        <option value="junior">Junior</option>
                    </SelectField>
                    <Button block className="mt-6">
                        Áp dụng
                    </Button>
                </Dialog>
            );
        case 'dialog-drawer':
            return (
                <Dialog variant="drawer" title="Bộ lọc" onClose={noop}>
                    <p className="text-sm text-muted">Nội dung của ngăn bên.</p>
                </Dialog>
            );
        case 'confirm-dialog':
            return (
                <ConfirmDialog title="Xoá tin tuyển dụng?" confirmLabel="Xoá" onConfirm={noop} onClose={noop}>
                    Tin &quot;Lập trình viên&quot; và các đơn ứng tuyển của nó sẽ bị xoá. Thao tác này không hoàn tác được.
                </ConfirmDialog>
            );
        default:
            return <p>Unknown modal</p>;
    }
};

const Gallery = () => {
    const modal = new URLSearchParams(window.location.search).get('modal');
    if (modal)
        return (
            <>
                {/* Something behind the modal, so the scrim and the shadow are photographed over a page and not over nothing. */}
                <main className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-6">
                    <JobCard job={JOBS[0] as Job} />
                    <JobCard job={JOBS[1] as Job} />
                    <JobCard job={JOBS[2] as Job} />
                </main>
                <Modal id={modal} />
            </>
        );

    return (
        <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
            <Cases />
        </main>
    );
};

export default Gallery;
