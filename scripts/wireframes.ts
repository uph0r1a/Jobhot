/**
 * UI-01: low-fidelity wireframes for every page group, as SVG (Figma and Penpot both import SVG with editable text and shapes).
 * One definition per screen is drawn at two widths: columns stack and tables become cards on the phone. Run `node scripts/wireframes.ts` to rewrite
 * docs/design/wireframes/; scripts/wireframes.test.ts fails when the committed files differ. Wireframes show structure and priority, not colour or type.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Node =
    | { t: 'title'; text: string }
    | { t: 'head'; text: string }
    | { t: 'text'; text: string }
    | { t: 'button'; text: string; primary?: boolean }
    | { t: 'field'; label: string; value?: string }
    | { t: 'chips'; items: string[] }
    | { t: 'box'; label: string; height: number }
    | { t: 'card'; children: Node[] }
    | { t: 'cols'; widths: number[]; cols: Node[][] }
    | { t: 'table'; heads: string[]; rows: string[][] }
    | { t: 'only'; on: 'desktop' | 'phone'; children: Node[] }
    /** A numbered callout; `ref` is a finding in docs/design/research.md, `proposed` marks a change from the built app. */
    | { t: 'note'; ref: string; text: string; proposed?: boolean; node: Node };

export interface Screen {
    id: string;
    group: string;
    name: string;
    /** The addresses of src/routes/manifest.ts this screen stands for. */
    routes: string[];
    chrome: 'public' | 'auth' | 'app';
    nav?: string[];
    /** Which entry of `nav` is the current one. */
    active?: number;
    body: Node[];
}

const title = (text: string): Node => ({ t: 'title', text });
const head = (text: string): Node => ({ t: 'head', text });
const text = (value: string): Node => ({ t: 'text', text: value });
const button = (value: string, primary = false): Node => ({ t: 'button', text: value, primary });
const field = (label: string, value?: string): Node => ({ t: 'field', label, value });
const chips = (...items: string[]): Node => ({ t: 'chips', items });
const box = (label: string, height: number): Node => ({ t: 'box', label, height });
const card = (...children: Node[]): Node => ({ t: 'card', children });
const cols = (widths: number[], ...children: Node[][]): Node => ({ t: 'cols', widths, cols: children });
const table = (heads: string[], ...rows: string[][]): Node => ({ t: 'table', heads, rows });
const desktop = (...children: Node[]): Node => ({ t: 'only', on: 'desktop', children });
const phone = (...children: Node[]): Node => ({ t: 'only', on: 'phone', children });
const note = (ref: string, value: string, node: Node): Node => ({ t: 'note', ref, text: value, node });
const propose = (ref: string, value: string, node: Node): Node => ({ t: 'note', ref, text: value, node, proposed: true });

const job = (name: string, extra: Node[] = []): Node => card(head(name), text('Công ty · Địa điểm'), text('15 – 25 triệu'), chips('Toàn thời gian', 'Còn 12 ngày'), ...extra);
const search = (): Node => cols([5, 3, 2], [field('Từ khoá', 'Vị trí, kỹ năng, công ty')], [field('Địa điểm', 'Toàn quốc')], [button('Tìm việc', true)]);
const stats = (...labels: string[]): Node =>
    cols(
        labels.map(() => 1),
        ...labels.map((label) => [card(text(label), head('00'))]),
    );
const jobsAdmin = ['Tổng quan', 'Người dùng', 'Bài đăng', 'Danh mục', 'Liên hệ', 'Đánh giá', 'Nhật ký'];
const employerNav = ['Tổng quan', 'Tin đăng', 'Ứng viên', 'Tin nhắn', 'Công ty'];

export const SCREENS: Screen[] = [
    {
        id: 'landing',
        group: 'Landing',
        name: 'Trang chủ',
        routes: ['/'],
        chrome: 'public',
        body: [
            cols(
                [7, 5],
                [title('Việc làm nóng hổi, đang chờ bạn.'), note('R1', 'Search is the first action; no sign-in needed.', search()), chips('Frontend', 'Kế toán', 'Từ xa')],
                [card(head('Mới đăng gần đây'), job('Việc 1'), job('Việc 2'))],
            ),
            head('Ngành đang tuyển nhiều'),
            cols([1, 1, 1], [card(text('Ngành · 00 việc'))], [card(text('Ngành · 00 việc'))], [card(text('Ngành · 00 việc'))]),
            head('Đang tuyển gần đây'),
            cols([1, 1, 1], [card(text('Công ty'))], [card(text('Công ty'))], [card(text('Công ty'))]),
            card(head('Bạn đang tuyển người?'), button('Đăng tin tuyển dụng')),
        ],
    },
    {
        id: 'job-search',
        group: 'Job search / results',
        name: 'Việc làm',
        routes: ['/jobs'],
        chrome: 'public',
        body: [
            title('Việc làm'),
            desktop(search()),
            phone(cols([3, 1], [field('Từ khoá')], [note('R4', 'Filters apply as one batch from a sheet.', button('Lọc (2)'))])),
            cols([3, 2], [chips('Hà Nội ×', 'Toàn thời gian ×', 'Xóa tất cả')], [note('R5', 'Alert on the current search.', button('Nhận email khi có việc mới'))]),
            text('128 kết quả · Sắp xếp: Mới nhất'),
            cols(
                [2, 4, 5],
                [
                    desktop(
                        card(
                            head('Hình thức'),
                            text('☐ Toàn thời gian (80)'),
                            head('Cấp bậc'),
                            text('☐ Junior (30)'),
                            head('Mức lương'),
                            propose('R2', 'Salary filter: it is the top deal-breaker when missing.', field('Từ (triệu)', '10')),
                        ),
                    ),
                ],
                [propose('R6', 'Show the posting date, not only the “Mới” badge.', job('Việc 1', [text('Đăng 2 ngày trước')])), job('Việc 2'), job('Việc 3'), button('Xem thêm')],
                [desktop(card(head('Việc 1'), text('Công ty · Hà Nội · 15 – 25 triệu'), button('Xem tin và ứng tuyển', true), head('Mô tả công việc'), box('mô tả', 180)))],
            ),
        ],
    },
    {
        id: 'companies',
        group: 'Job search / results',
        name: 'Công ty',
        routes: ['/companies'],
        chrome: 'public',
        body: [
            title('Công ty'),
            field('Tìm công ty'),
            cols([1, 1, 1], [card(head('Công ty A'), text('3 việc đang tuyển'))], [card(head('Công ty B'), text('1 việc đang tuyển'))], [card(head('Công ty C'), text('2 việc đang tuyển'))]),
        ],
    },
    {
        id: 'company',
        group: 'Job search / results',
        name: 'Trang công ty',
        routes: ['/companies/:id'],
        chrome: 'public',
        body: [
            title('Công ty A'),
            text('Lĩnh vực · quy mô · địa chỉ'),
            field('Theo dõi'),
            card(head('Kế toán trưởng'), text('Hà Nội · Toàn thời gian')),
            card(head('Lập trình viên'), text('Đà Nẵng · Từ xa')),
        ],
    },
    {
        id: 'job-detail',
        group: 'Job detail',
        name: 'Chi tiết việc làm',
        routes: ['/jobs/:id', '/viec-lam/:slug'],
        chrome: 'public',
        body: [
            text('← Quay lại kết quả'),
            cols(
                [2, 1],
                [
                    title('Lập trình viên Frontend'),
                    text('Công ty · Địa điểm'),
                    note('R2', 'Salary, place, type and deadline before any prose.', stats('Mức lương', 'Địa điểm', 'Hình thức', 'Hạn nộp')),
                    head('Mô tả công việc'),
                    note('R3', 'Plain lists, short sections.', box('mô tả · yêu cầu · quyền lợi', 220)),
                    head('Việc làm tương tự'),
                    cols([1, 1], [job('Việc A')], [job('Việc B')]),
                ],
                [
                    card(button('Ứng tuyển ngay', true), button('Lưu việc làm'), propose('R7', 'Say what happens after applying.', text('Bạn sẽ thấy trạng thái đơn ở trang Đơn ứng tuyển.'))),
                    card(head('Về công ty'), box('giới thiệu', 80)),
                ],
            ),
            phone(note('R8', 'The apply button stays fixed at the bottom.', card(cols([1, 4], [button('♡')], [button('Ứng tuyển ngay', true)])))),
        ],
    },
    {
        id: 'login',
        group: 'Auth',
        name: 'Đăng nhập',
        routes: ['/login'],
        chrome: 'auth',
        body: [
            title('Đăng nhập'),
            note('R1', 'Asked only when an action needs it; returns to that page.', field('Email')),
            field('Mật khẩu'),
            text('Quên mật khẩu?'),
            button('Đăng nhập', true),
            text('Chưa có tài khoản? Đăng ký'),
        ],
    },
    {
        id: 'register',
        group: 'Auth',
        name: 'Đăng ký',
        routes: ['/register'],
        chrome: 'auth',
        body: [
            title('Tạo tài khoản'),
            text('Bước 1/2: Thông tin · Bước 2/2: Loại tài khoản'),
            note('R9', 'Few fields; the rest is filled in later.', field('Họ và tên')),
            field('Email'),
            field('Mật khẩu', 'Tối thiểu 8 ký tự'),
            button('Tiếp theo', true),
        ],
    },
    {
        id: 'forgot-password',
        group: 'Auth',
        name: 'Quên mật khẩu',
        routes: ['/forgot-password'],
        chrome: 'auth',
        body: [title('Quên mật khẩu'), text('1 Email → 2 Mã xác nhận → 3 Mật khẩu mới'), field('Địa chỉ email'), button('Gửi mã xác nhận', true), text('Quay lại đăng nhập')],
    },
    {
        id: 'seeker-overview',
        group: 'Seeker dashboard',
        name: 'Tổng quan',
        routes: ['/overview'],
        chrome: 'public',
        body: [
            title('Tổng quan'),
            card(head('Cần chú ý'), text('2 tin nhắn chưa đọc · 1 việc đã lưu sắp hết hạn')),
            cols(
                [1, 1],
                [
                    card(head('Đơn ứng tuyển'), note('R7', 'Status per application, newest first.', text('Việc 1 — Đang xét')), text('Việc 2 — Phỏng vấn')),
                    card(head('Hồ sơ'), text('Hoàn thiện 60% — còn thiếu: Kỹ năng'), button('Cập nhật hồ sơ')),
                ],
                [
                    card(head('Việc làm đã lưu'), text('Việc 3 · hạn 31/12')),
                    propose('R5', 'Reach saved searches from the dashboard.', card(head('Cảnh báo việc làm'), text('2 tìm kiếm đã lưu'), button('Quản lý'))),
                    card(head('CV của bạn'), text('cv.pdf'), button('Quản lý CV')),
                ],
            ),
        ],
    },
    {
        id: 'seeker-profile',
        group: 'Seeker dashboard',
        name: 'Hồ sơ và CV',
        routes: ['/account'],
        chrome: 'public',
        body: [
            propose('R10', 'One heading that matches the menu, and two tabs instead of one long page.', title('Hồ sơ của tôi')),
            chips('Hồ sơ', 'CV'),
            cols(
                [2, 1],
                [
                    card(head('Thông tin cá nhân'), field('Họ và tên'), field('Số điện thoại'), field('Địa chỉ')),
                    card(head('Thông tin nghề nghiệp'), field('Vị trí mong muốn'), field('Kỹ năng')),
                    button('Lưu thay đổi', true),
                ],
                [card(head('CV gửi kèm đơn'), text('cv.pdf'), button('Thay CV')), card(head('Độ hoàn thiện'), box('thanh tiến độ', 24))],
            ),
        ],
    },
    {
        id: 'account-settings',
        group: 'Seeker dashboard',
        name: 'Cài đặt tài khoản',
        routes: ['/settings'],
        chrome: 'public',
        body: [
            title('Cài đặt tài khoản'),
            card(head('Đổi mật khẩu'), field('Mật khẩu hiện tại'), field('Mật khẩu mới'), field('Nhập lại mật khẩu mới'), button('Đổi mật khẩu', true)),
            card(head('Đổi email'), field('Email mới'), field('Mật khẩu'), button('Gửi mã xác nhận')),
            card(head('Phiên đăng nhập'), text('Chrome · Windows (thiết bị này)'), text('Firefox · Android'), button('Đăng xuất khỏi mọi thiết bị')),
            card(head('Dữ liệu của bạn'), button('Tải dữ liệu của tôi'), button('Xóa tài khoản')),
        ],
    },
    {
        id: 'notifications',
        group: 'Seeker dashboard',
        name: 'Thông báo',
        routes: ['/notifications'],
        chrome: 'public',
        body: [
            title('Thông báo'),
            cols([3, 2], [text('2 chưa đọc')], [button('Đánh dấu tất cả đã đọc')]),
            card(head('Đơn ứng tuyển “Kế toán” có cập nhật'), text('Trạng thái: Phỏng vấn.'), chips('Mới')),
            card(head('Đã gửi đơn ứng tuyển “Kế toán”'), text('Đơn đã được gửi tới Công ty.')),
        ],
    },
    {
        id: 'seeker-saved',
        group: 'Seeker dashboard',
        name: 'Việc làm đã lưu',
        routes: ['/saved'],
        chrome: 'public',
        body: [title('Việc làm đã lưu'), text('3 việc làm'), cols([1, 1], [job('Việc 1', [button('Ứng tuyển', true)])], [job('Việc 2', [button('Ứng tuyển', true)])])],
    },
    {
        id: 'seeker-applications',
        group: 'Seeker dashboard',
        name: 'Đơn ứng tuyển',
        routes: ['/applications'],
        chrome: 'public',
        body: [
            title('Đơn ứng tuyển'),
            propose(
                'R7',
                'Show the steps of each application, with no invented dates.',
                card(head('Việc 1'), text('Công ty · Nộp ngày 01/12'), chips('✓ Đã nộp', '● Đang xét', 'Phỏng vấn', 'Kết quả'), button('Nhắn tin')),
            ),
            card(head('Việc 2'), text('Công ty · Nộp ngày 20/11'), chips('✓ Đã nộp', '● Từ chối'), button('Xem tin')),
        ],
    },
    {
        id: 'messages',
        group: 'Seeker dashboard',
        name: 'Tin nhắn (ứng viên và nhà tuyển dụng)',
        routes: ['/messages'],
        chrome: 'public',
        body: [
            title('Tin nhắn'),
            cols(
                [2, 3],
                [card(head('Công ty A'), text('Việc 1 · 2 chưa đọc')), card(head('Công ty B'), text('Việc 2'))],
                [card(head('Việc 1'), box('lịch sử trò chuyện', 220), field('Tin nhắn'), button('Gửi', true))],
            ),
        ],
    },
    {
        id: 'employer-overview',
        group: 'Employer dashboard',
        name: 'Nhà tuyển dụng — Tổng quan',
        routes: ['/employer'],
        chrome: 'app',
        nav: employerNav,
        body: [
            title('Tổng quan'),
            note('R11', 'Counts that lead to work: waiting approval, new applicants.', stats('Đang tuyển', 'Ứng viên', 'Mới', 'Chờ duyệt')),
            cols(
                [1, 1],
                [card(head('Tin gần đây'), text('Tên tin dài được cắt gọn… · Đang tuyển'), text('Kế toán · Chờ duyệt'))],
                [card(head('Ứng viên mới nhất'), text('Nguyễn A — Mới'), text('Trần B — Phù hợp'))],
            ),
        ],
    },
    {
        id: 'employer-jobs',
        active: 1,
        group: 'Employer dashboard',
        name: 'Quản lý tin đăng',
        routes: ['/employer'],
        chrome: 'app',
        nav: employerNav,
        body: [
            title('Quản lý tin đăng'),
            cols([3, 1], [field('Tìm tin')], [button('Đăng tin mới', true)]),
            chips('Tất cả', 'Đang tuyển', 'Chờ duyệt', 'Đã đóng'),
            table(['Tin', 'Ứng viên', 'Trạng thái', 'Hạn', 'Thao tác'], ['Frontend', '12', 'Đang tuyển', '31/12', 'Sửa · Đóng'], ['Kế toán', '2', 'Chờ duyệt', '15/01', 'Sửa']),
        ],
    },
    {
        id: 'employer-applicants',
        active: 2,
        group: 'Employer dashboard',
        name: 'Quản lý ứng viên',
        routes: ['/employer'],
        chrome: 'app',
        nav: employerNav,
        body: [
            title('Quản lý ứng viên'),
            cols([1, 1], [field('Tin tuyển dụng', 'Tất cả')], [field('Giai đoạn', 'Tất cả')]),
            note(
                'R12',
                'Read a CV and set the stage without leaving the list.',
                table(['Ứng viên', 'Vị trí', 'Ngày nộp', 'Giai đoạn', 'CV'], ['Nguyễn A', 'Frontend', '02/12', 'Mới ▾', 'Xem'], ['Trần B', 'Frontend', '01/12', 'Phù hợp ▾', 'Xem']),
            ),
        ],
    },
    {
        id: 'employer-company',
        active: 4,
        group: 'Employer dashboard',
        name: 'Thông tin công ty',
        routes: ['/employer'],
        chrome: 'app',
        nav: employerNav,
        body: [
            title('Thông tin công ty'),
            card(cols([1, 1], [field('Tên công ty'), field('Ngành'), field('Website')], [field('Email liên hệ'), field('Quy mô'), field('Địa chỉ')]), field('Giới thiệu'), button('Lưu', true)),
        ],
    },
    {
        id: 'admin-overview',
        group: 'Admin console',
        name: 'Quản trị — Tổng quan',
        routes: ['/admin'],
        chrome: 'app',
        nav: jobsAdmin,
        body: [
            title('Tổng quan'),
            stats('Bài đăng', 'Chờ duyệt', 'Người dùng', 'Ứng tuyển'),
            cols(
                [2, 1],
                [card(head('Hoạt động 6 tháng'), box('biểu đồ cột + bảng dữ liệu', 180))],
                [card(head('Việc cần làm'), note('R11', 'Pending jobs first, oldest first.', button('Duyệt 3 tin chờ', true)))],
            ),
        ],
    },
    {
        id: 'admin-list',
        active: 2,
        group: 'Admin console',
        name: 'Quản trị — Danh sách (người dùng, bài đăng, danh mục, liên hệ, đánh giá, nhật ký)',
        routes: ['/admin'],
        chrome: 'app',
        nav: jobsAdmin,
        body: [
            title('Quản lý bài đăng'),
            cols([3, 2, 2], [field('Tìm kiếm')], [field('Trạng thái', 'Chờ duyệt')], [field('Sắp xếp', 'Cũ nhất')]),
            table(['Tiêu đề', 'Công ty', 'Ngày gửi', 'Trạng thái', 'Thao tác'], ['Frontend', 'ACME', '01/12', 'Chờ duyệt', 'Duyệt · Xóa'], ['Kế toán', 'ABC', '02/12', 'Đang tuyển', 'Đóng · Xóa']),
            note('R13', 'Destructive actions ask to confirm.', text('← Trang 1 / 4 →')),
        ],
    },
];

export const WIDTHS = { desktop: 1440, phone: 390 } as const;
export type Device = keyof typeof WIDTHS;

const NOTE_WIDTH = 320;
const INK = '#222222';
const LINE = '#9a9a9a';
const FILL = '#f2f2f2';
const MARK = '#b3261e';

const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** Greedy wrap by an average glyph width; enough for boxes that have to hold the text, not for typesetting. */
export const wrap = (value: string, width: number, size: number): string[] => {
    const max = Math.max(4, Math.floor(width / (size * 0.56)));
    const lines: string[] = [];
    let line = '';
    for (const word of value.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (next.length > max && line) {
            lines.push(line);
            line = word;
        } else line = next;
    }
    return [...lines, line];
};

interface Note {
    ref: string;
    text: string;
    proposed: boolean;
}

const draw = (screen: Screen, device: Device) => {
    const out: string[] = [];
    const notes: Note[] = [];
    const isPhone = device === 'phone';
    const rect = (x: number, y: number, w: number, h: number, fill = 'none', stroke = LINE, dash = '') =>
        out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${fill}" stroke="${stroke}"${dash && ` stroke-dasharray="${dash}"`}/>`);
    const write = (x: number, y: number, value: string, size = 14, weight = 400, fill = INK) =>
        out.push(`<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}">${escape(value)}</text>`);
    const paragraph = (x: number, y: number, w: number, value: string, size: number, weight: number) => {
        const lines = wrap(value, w, size);
        lines.forEach((line, i) => write(x, y + size + i * size * 1.35, line, size, weight));
        return Math.ceil(size * 0.35 + lines.length * size * 1.35);
    };

    const stack = (nodes: Node[], x: number, y: number, w: number): number => {
        let height = 0;
        for (const node of nodes) {
            const used = one(node, x, y + height, w);
            if (used > 0) height += used + 12;
        }
        return Math.max(0, height - 12);
    };

    const one = (node: Node, x: number, y: number, w: number): number => {
        switch (node.t) {
            case 'title':
                return paragraph(x, y, w, node.text, isPhone ? 24 : 34, 700);
            case 'head':
                return paragraph(x, y, w, node.text, 17, 700);
            case 'text':
                return paragraph(x, y, w, node.text, 14, 400);
            case 'button': {
                const lines = wrap(node.text, w - 24, 14);
                const h = 26 + lines.length * 18;
                rect(x, y, w, h, node.primary ? '#4a4a4a' : '#ffffff', INK);
                lines.forEach((line, i) => write(x + 12, y + 27 + i * 18, line, 14, 700, node.primary ? '#ffffff' : INK));
                return h;
            }
            case 'field':
                write(x, y + 13, node.label, 12, 700);
                rect(x, y + 20, w, 44, '#ffffff');
                if (node.value) write(x + 12, y + 47, node.value.slice(0, Math.floor((w - 24) / 8)), 14, 400, '#6a6a6a');
                return 64;
            case 'chips': {
                let cx = x;
                let cy = y;
                for (const item of node.items) {
                    const width = Math.min(w, Math.ceil(item.length * 7.4) + 24);
                    if (cx + width > x + w && cx > x) {
                        cx = x;
                        cy += 36;
                    }
                    rect(cx, cy, width, 28, FILL);
                    write(cx + 12, cy + 19, item, 12);
                    cx += width + 8;
                }
                return cy - y + 28;
            }
            case 'box':
                rect(x, y, w, node.height, FILL, LINE, '6 4');
                wrap(node.label, w - 24, 12).forEach((line, i) => write(x + 12, y + 20 + i * 16, line, 12, 400, '#555555'));
                return node.height;
            case 'card': {
                const at = out.length;
                const h = stack(node.children, x + 16, y + 16, w - 32) + 32;
                const before = out.length;
                rect(x, y, w, h, '#ffffff');
                out.splice(at, 0, ...out.splice(before, 1)); // behind its content
                return h;
            }
            case 'cols': {
                if (
                    isPhone &&
                    !(node.widths.length === 2 && node.widths[0] !== node.widths[1] && node.cols.every((c) => c.length === 1 && (c[0]?.t === 'button' || c[0]?.t === 'field' || c[0]?.t === 'note')))
                )
                    return stack(node.cols.flat(), x, y, w);
                const gap = isPhone ? 8 : 20;
                const total = node.widths.reduce((a, b) => a + b, 0);
                let cx = x;
                let tallest = 0;
                node.cols.forEach((children, i) => {
                    const width = Math.floor(((w - gap * (node.cols.length - 1)) * (node.widths[i] ?? 1)) / total);
                    tallest = Math.max(tallest, stack(children, cx, y, width));
                    cx += width + gap;
                });
                return tallest;
            }
            case 'table': {
                if (isPhone)
                    return stack(
                        node.rows.map((row) => card(head(row[0] ?? ''), ...row.slice(1).map((cell, i) => text(`${node.heads[i + 1]}: ${cell}`)))),
                        x,
                        y,
                        w,
                    );
                const cell = w / node.heads.length;
                [node.heads, ...node.rows].forEach((row, r) => {
                    rect(x, y + r * 44, w, 44, r === 0 ? FILL : '#ffffff');
                    row.forEach((value, i) => write(x + 12 + i * cell, y + r * 44 + 27, value, 13, r === 0 ? 700 : 400));
                });
                return (node.rows.length + 1) * 44;
            }
            case 'only':
                return node.on === device ? stack(node.children, x, y, w) : 0;
            case 'note': {
                const h = one(node.node, x, y, w);
                if (h > 0) {
                    notes.push({ ref: node.ref, text: node.text, proposed: node.proposed === true });
                    if (node.proposed) rect(x - 4, y - 4, w + 8, h + 8, 'none', MARK, '6 4');
                    out.push(`<circle cx="${x + w}" cy="${y}" r="11" fill="${MARK}"/>`);
                    write(x + w - (notes.length > 9 ? 7 : 4), y + 4, String(notes.length), 12, 700, '#ffffff');
                }
                return h;
            }
        }
    };

    const width = WIDTHS[device];
    const margin = isPhone ? 16 : 48;
    const nav = screen.nav ?? [];
    let height: number;
    if (screen.chrome === 'auth') {
        if (!isPhone) {
            rect(0, 0, 600, 760, FILL);
            write(48, 80, 'JobHot', 22, 700);
            write(48, 360, 'Khung thương hiệu', 20, 700);
        } else write(16, 40, 'JobHot', 20, 700);
        height = stack(screen.body, isPhone ? 16 : 780, isPhone ? 64 : 120, isPhone ? width - 32 : 480) + (isPhone ? 96 : 160);
    } else if (screen.chrome === 'app') {
        if (!isPhone) {
            rect(0, 0, 240, 900, FILL);
            write(24, 40, 'JobHot', 20, 700);
            nav.forEach((item, i) => write(24, 96 + i * 44, item, 14, i === (screen.active ?? 0) ? 700 : 400));
            height = stack(screen.body, 280, 32, width - 320) + 64;
        } else {
            write(16, 36, 'JobHot', 20, 700);
            height = stack(screen.body, 16, 64, width - 32) + 80;
            const shown = nav.length > 5 ? [...nav.slice(0, 4), 'Khác'] : nav;
            rect(0, height, width, 60, FILL);
            shown.forEach((item, i) => write(8 + i * (width / shown.length), height + 36, item, 11, i === Math.min(screen.active ?? 0, shown.length - 1) ? 700 : 400));
            height += 60;
        }
    } else {
        rect(margin / 2, 12, width - margin, 52, '#ffffff');
        write(
            margin,
            45,
            isPhone
                ? 'JobHot                                             ☰'
                : 'JobHot     Việc làm     Công ty     Về JobHot                                                                          Đăng nhập  |  Đăng ký',
            14,
            700,
        );
        height = stack(screen.body, margin, 88, width - margin * 2) + 120;
        rect(0, height, width, 60, '#4a4a4a', '#4a4a4a');
        write(margin, height + 36, '© JobHot · Liên hệ · Điều khoản · Quyền riêng tư', 12, 400, '#ffffff');
        height += 60;
    }
    height = Math.max(height, screen.chrome === 'auth' && !isPhone ? 760 : screen.chrome === 'app' && !isPhone ? 900 : 0);
    return { body: out.join('\n'), notes, width, height };
};

export const renderScreen = (screen: Screen, device: Device): string => {
    const { body, notes, width, height } = draw(screen, device);
    let y = 40;
    const side = notes.map((item, i) => {
        const lines = wrap(`${item.proposed ? 'PROPOSED · ' : ''}${item.text} [${item.ref}]`, NOTE_WIDTH - 52, 13);
        const block = [
            `<circle cx="${width + 30}" cy="${y}" r="11" fill="${MARK}"/>`,
            `<text x="${width + (i > 8 ? 23 : 26)}" y="${y + 4}" font-size="12" font-weight="700" fill="#ffffff">${i + 1}</text>`,
        ];
        lines.forEach((line, n) => block.push(`<text x="${width + 50}" y="${y + 5 + n * 18}" font-size="13" fill="${INK}">${escape(line)}</text>`));
        y += lines.length * 18 + 20;
        return block.join('\n');
    });
    const total = Math.max(height, y);
    const whole = width + NOTE_WIDTH;
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${whole}" height="${total}" viewBox="0 0 ${whole} ${total}" font-family="Be Vietnam Pro, Arial, sans-serif">`,
        `<title>${escape(`${screen.group} — ${screen.name} (${device} ${width}px)`)}</title>`,
        `<rect width="${whole}" height="${total}" fill="#e4e4e4"/>`,
        `<rect width="${width}" height="${total}" fill="#fafafa"/>`,
        body,
        ...side,
        '</svg>',
        '',
    ].join('\n');
};

export const renderAll = (): Map<string, string> => {
    const files = new Map<string, string>();
    const sections: string[] = [];
    for (const screen of SCREENS) {
        const images = (Object.keys(WIDTHS) as Device[]).map((device) => {
            const name = `${screen.id}-${device}.svg`;
            files.set(name, renderScreen(screen, device));
            return `<figure><img src="${name}" alt="${escape(`${screen.name}, ${device} wireframe`)}" loading="lazy"><figcaption><a href="${name}">${name}</a></figcaption></figure>`;
        });
        sections.push(`<h2 id="${screen.id}">${escape(`${screen.group} — ${screen.name}`)}</h2>\n${images.join('\n')}`);
    }
    files.set(
        'index.html',
        [
            '<!doctype html>',
            '<html lang="vi">',
            '<meta charset="utf-8">',
            '<meta name="viewport" content="width=device-width, initial-scale=1">',
            '<title>JobHot wireframes</title>',
            '<style>body{font-family:sans-serif;margin:16px}img{max-width:100%;height:auto;border:1px solid #999}figure{margin:0 0 24px}</style>',
            '<h1>JobHot wireframes (UI-01)</h1>',
            '<p>Red circles are notes; a dashed red frame is a proposed change that the app does not have yet. Findings (R1…) are in ../research.md.</p>',
            ...SCREENS.map((s) => `<a href="#${s.id}">${escape(s.name)}</a><br>`),
            ...sections,
            '',
        ].join('\n'),
    );
    return files;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'design', 'wireframes');
    mkdirSync(dir, { recursive: true });
    const files = renderAll();
    for (const [name, content] of files) writeFileSync(join(dir, name), content);
    process.stdout.write(`wrote ${files.size} files to docs/design/wireframes\n`);
}
