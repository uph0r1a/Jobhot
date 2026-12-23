import { useEffect, useRef, useState } from 'react';
import {
    Bell,
    Bookmark,
    BriefcaseBusiness,
    Building2,
    ChevronDown,
    CircleCheck,
    FileUser,
    Inbox,
    LayoutGrid,
    LogIn,
    Moon,
    ShieldCheck,
    Sun,
    Users,
    TriangleAlert,
    X,
    PanelsTopLeft,
} from 'lucide-react';
import Dialog from '../../components/ui/Dialog';
import avatar from './assets/avatar.jpg';
import mark from './assets/mark.svg';
import Flight from './Flight';
import { jobs, pages, type Page, type Job } from './data';
import Seeker from './Seeker';
import Workspace from './Workspace';
import System from './System';
import './ember.css';
const current = (): Page => {
    const slug = location.hash.slice(1);
    return !slug ? 'applications' : Object.hasOwn(pages, slug) ? (slug as Page) : '404';
};
const states = { ready: 'Có dữ liệu', loading: 'Đang tải', empty: 'Trống', error: 'Lỗi tải' };
type View = keyof typeof states;
export default function Ember() {
    const [page, setPage] = useState(current),
        [view, setView] = useState<View>('ready'),
        [items, setItems] = useState<Job[]>(jobs),
        [modal, open] = useState(''),
        [message, notify] = useState(''),
        [unread, setUnread] = useState(true);
    const [theme, setTheme] = useState(() => localStorage.getItem('ember-theme') || 'auto');
    const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
    const night = theme === 'auto' ? dark : theme === 'dark';
    const menu = useRef<HTMLDetailsElement>(null);
    const [profile, setProfile] = useState({ name: 'Nguyễn Minh Anh', email: 'minhanh@example.com', title: 'Product Designer', city: 'TP. Hồ Chí Minh', cv: 'MinhAnh_ProductDesign.pdf' });
    const employer = ['employer', 'pipeline', 'company'].includes(page),
        admin = ['admin', 'users'].includes(page),
        mine = ['applications', 'saved', 'profile'].includes(page),
        seeker = mine || page === 'jobs' || page === 'companies';
    const applied = items.filter((j) => j.status),
        saved = items.filter((j) => j.saved);
    useEffect(() => {
        const root = document.documentElement;
        if (theme === 'auto') delete root.dataset.theme;
        else root.dataset.theme = theme;
        localStorage.setItem('ember-theme', theme);
    }, [theme]);
    useEffect(() => {
        document.title = pages[page] + ' · JobHot';
    }, [page]);
    useEffect(() => {
        const link = document.createElement('link');
        link.rel = 'icon';
        link.href = mark;
        document.head.append(link);
        const media = matchMedia('(prefers-color-scheme: dark)');
        const update = () => setDark(media.matches);
        const navigate = () => {
            setPage(current());
            setView('ready');
            open('');
            window.scrollTo(0, 0);
        };
        const click = (e: Event) => {
            if (menu.current && !menu.current.contains(e.target as Node)) menu.current.open = false;
        };
        const key = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && menu.current) menu.current.open = false;
        };
        media.addEventListener('change', update);
        window.addEventListener('hashchange', navigate);
        document.addEventListener('click', click);
        document.addEventListener('keydown', key);
        return () => {
            link.remove();
            media.removeEventListener('change', update);
            window.removeEventListener('hashchange', navigate);
            document.removeEventListener('click', click);
            document.removeEventListener('keydown', key);
        };
    }, []);
    useEffect(() => {
        if (!message) return;
        const id = setTimeout(() => notify(''), 3000);
        return () => clearTimeout(id);
    }, [message]);
    function close() {
        open('');
        if (menu.current) menu.current.open = false;
    }
    function go(p: Page) {
        close();
        setView('ready');
        location.assign('#' + p);
        setPage(p);
        window.scrollTo(0, 0);
    }
    const tab = (p: Page, label: string, Icon: typeof Bell, count?: number) => (
        <button type="button" aria-current={page === p ? 'page' : undefined} onClick={() => go(p)}>
            <Icon />
            {label}
            {count !== undefined && <span>{count}</span>}
        </button>
    );
    const account = (p: Page, label: string, Icon: typeof Bell) => (
        <button type="button" onClick={() => go(p)}>
            <Icon />
            {label}
        </button>
    );
    const previews = () => {
        close();
        open('frames');
    };
    return (
        <div className={'ember ' + (employer || admin ? 'dense' : '')}>
            <header className="mast">
                <div className="wrap bar">
                    <button type="button" className="brand" onClick={() => go('applications')}>
                        <img src={mark} alt="" />
                        JobHot
                    </button>
                    <nav aria-label="Chính">
                        {(['jobs', 'companies', 'applications'] as const).map((p) => (
                            <button type="button" key={p} aria-current={(p === 'applications' ? mine : page === p) ? 'page' : undefined} onClick={() => go(p)}>
                                {pages[p]}
                            </button>
                        ))}
                    </nav>
                    <div className="tools">
                        <button type="button" className="icon" aria-label={night ? 'Chế độ sáng' : 'Chế độ tối'} onClick={() => setTheme(night ? 'light' : 'dark')}>
                            {night ? <Sun /> : <Moon />}
                        </button>
                        <button
                            type="button"
                            className="icon"
                            aria-label="Thông báo"
                            onClick={() => {
                                open('bell');
                                setUnread(false);
                            }}
                        >
                            <Bell />
                            {unread && <i />}
                        </button>
                        <details ref={menu}>
                            <summary aria-label="Menu tài khoản">
                                <img src={avatar} alt="" />
                                <span>{profile.name.split(' ').slice(-2).join(' ')}</span>
                                <ChevronDown />
                            </summary>
                            <div className="dropdown panel">
                                {account('profile', 'Hồ sơ & CV', FileUser)}
                                {account('applications', 'Việc làm của tôi', BriefcaseBusiness)}
                                {account('employer', 'Nhà tuyển dụng', Building2)}
                                {account('admin', 'Quản trị', ShieldCheck)}
                                <hr />
                                {account('login', 'Đăng nhập', LogIn)}
                                <button type="button" onClick={previews}>
                                    <PanelsTopLeft />
                                    Bản mẫu DES-07
                                </button>
                            </div>
                        </details>
                    </div>
                </div>
            </header>
            <main className="wrap">
                {(seeker || employer || admin) && (
                    <>
                        <div className="intro">
                            <div>
                                <h1>{pages[page]}</h1>
                                {mine && <p>Theo dõi ứng tuyển, quản lý việc đã lưu và hồ sơ của bạn.</p>}
                            </div>
                            {seeker && <Flight />}
                        </div>
                        {mine && (
                            <nav className="tabs" aria-label="Cá nhân">
                                {tab('applications', 'Đã ứng tuyển', BriefcaseBusiness, applied.length)}
                                {tab('saved', 'Đã lưu', Bookmark, saved.length)}
                                {tab('profile', 'Hồ sơ & CV', FileUser)}
                            </nav>
                        )}
                        {employer && (
                            <nav className="tabs">
                                {tab('employer', 'Tin tuyển dụng', BriefcaseBusiness)}
                                {tab('pipeline', 'Ứng viên', Users)}
                                {tab('company', 'Công ty', Building2)}
                            </nav>
                        )}
                        {admin && (
                            <nav className="tabs">
                                {tab('admin', 'Kiểm duyệt', ShieldCheck)}
                                {tab('users', 'Tài khoản', Users)}
                            </nav>
                        )}
                    </>
                )}
                {view !== 'ready' ? (
                    <section className="panel center" role="status">
                        {view === 'loading' ? (
                            <>
                                <div className="skeleton" aria-label="Đang tải">
                                    {[1, 2, 3, 4].map((i) => (
                                        <div key={i} />
                                    ))}
                                </div>
                                <button type="button" className="btn" onClick={() => setView('ready')}>
                                    Hiện nội dung
                                </button>
                            </>
                        ) : view === 'empty' ? (
                            <>
                                <Inbox />
                                <h2>Chưa có dữ liệu</h2>
                                <p>Chưa có nội dung để hiển thị trong mục này.</p>
                                <button type="button" className="btn" onClick={() => setView('ready')}>
                                    Tải lại
                                </button>
                            </>
                        ) : (
                            <>
                                <TriangleAlert />
                                <h2>Không tải được nội dung</h2>
                                <p>Kiểm tra kết nối mạng rồi thử lại.</p>
                                <button type="button" className="btn primary" onClick={() => setView('ready')}>
                                    Thử lại
                                </button>
                            </>
                        )}
                    </section>
                ) : seeker ? (
                    <Seeker key={page} {...{ page, go, items, setItems, profile, setProfile, notify }} />
                ) : null}
                <div hidden={view !== 'ready' || (!employer && !admin)}>
                    <Workspace {...{ page, notify }} />
                </div>
                {!seeker && !employer && !admin && view === 'ready' && <System key={page} {...{ page, go, notify }} />}
            </main>
            <footer className="wrap">
                <span>JobHot · Bản mẫu</span>
                <button type="button" onClick={() => go('privacy')}>
                    Quyền riêng tư
                </button>
                <button type="button" onClick={() => go('terms')}>
                    Điều khoản
                </button>
                <button type="button" onClick={() => go('cookies')}>
                    Cookie
                </button>
                <button type="button" onClick={previews}>
                    <LayoutGrid />
                    DES-07
                </button>
            </footer>
            {modal === 'frames' && (
                <Dialog title="Bản mẫu DES-07" onClose={close}>
                    <div className="form">
                        <label>
                            Giao diện
                            <select value={theme} onChange={(e) => setTheme(e.target.value)}>
                                <option value="auto">Theo hệ thống</option>
                                <option value="light">Sáng</option>
                                <option value="dark">Tối</option>
                            </select>
                        </label>
                        <h3>Trạng thái trang hiện tại</h3>
                        <div className="actions">
                            {(Object.keys(states) as View[]).map((v) => (
                                <button
                                    type="button"
                                    className="btn"
                                    key={v}
                                    onClick={() => {
                                        setView(v);
                                        close();
                                        window.scrollTo(0, 0);
                                    }}
                                >
                                    {states[v]}
                                </button>
                            ))}
                        </div>
                        <h3>Màn hình</h3>
                        <div className="actions">
                            {(Object.keys(pages) as Page[]).map((p) => (
                                <button type="button" className="btn" key={p} onClick={() => go(p)}>
                                    {({ saved: 'Đã lưu', profile: 'Hồ sơ & CV', pipeline: 'Ứng viên', company: 'Hồ sơ công ty', users: 'Tài khoản' } as Partial<Record<Page, string>>)[p] ||
                                        (/^[0-9]/.test(p) ? p : pages[p])}
                                </button>
                            ))}
                        </div>
                    </div>
                </Dialog>
            )}
            {modal === 'bell' && (
                <Dialog title="Thông báo" onClose={close}>
                    <div className="form">
                        {applied.slice(0, 3).map((j) => (
                            <button type="button" className="notice" key={j.id} onClick={() => go('applications')}>
                                <b>
                                    {j.company} · {j.title}
                                </b>
                                <br />
                                {j.status} · {j.date}
                            </button>
                        ))}
                    </div>
                </Dialog>
            )}
            {message && (
                <div role="status" className="toast">
                    <CircleCheck />
                    {message}
                    <button type="button" aria-label="Đóng" onClick={() => notify('')}>
                        <X />
                    </button>
                </div>
            )}
        </div>
    );
}
