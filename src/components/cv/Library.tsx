import i18n from '../../i18n';
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Plus, LayoutGrid, List, ChevronDown, Ellipsis, Star, Copy, Trash2, Pencil, Printer, Eye, ArrowDownWideNarrow } from 'lucide-react';
import Dialog from '../ui/Dialog';
import { progress, labels, fields, templates, type Cv, type Library, type Profile } from './model';
import { Document } from './Document';
import { Artwork } from './Artwork';
import '../../../docs/design/cv.css';

export function PersonalFields({ initial }: { initial: Profile }) {
    return (
        <>
            {fields.map((k) => (
                <label key={k}>
                    {i18n.t(labels[k])}
                    {k === 'bio' ? (
                        <textarea rows={4} name={k} maxLength={3000} defaultValue={initial[k]} />
                    ) : (
                        <input name={k} type={k === 'email' ? 'email' : 'text'} required={k === 'name'} pattern={k === 'name' ? '.*\\S.*' : undefined} maxLength={3000} defaultValue={initial[k]} />
                    )}
                </label>
            ))}
        </>
    );
}
export function readFields(data: FormData) {
    return Object.fromEntries(fields.map((k) => [k, String(data.get(k) ?? '').trim()])) as Profile;
}
interface Props {
    profile: Profile;
    library: Library;
    save: (lib: Library) => Promise<void>;
    editProfile: () => void;
    avatar?: string;
    uploaded?: boolean;
    header?: (openTemplates: () => void) => ReactNode;
    local?: boolean;
}
export default function CvLibrary({ profile, library, save, editProfile, avatar, uploaded = false, header, local }: Props) {
    const [list, setList] = useState(false);
    const [sort, setSort] = useState('new');
    const [modal, setModal] = useState<'edit' | 'preview' | 'delete' | 'menu' | 'templates' | null>(null);
    const [selected, select] = useState<Cv | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const { items, primary } = library;
    const { score, missing } = progress(profile, uploaded || items.length > 0);
    const sorted = [...items].sort((a, b) => (sort === 'name' ? a.title.localeCompare(b.title, 'vi') : sort === 'old' ? a.updated - b.updated : b.updated - a.updated));
    const create = (template = 0) => {
        select({ ...profile, template, photo: Boolean(avatar), work: '', education: '', title: '', id: '', updated: 0 });
        setModal('edit');
    };
    const close = () => {
        if (!busy) {
            setModal(null);
            setError('');
        }
    };
    async function commit(next: Library) {
        if (next.items.length > 50) {
            setError(i18n.t('Thư viện đã có 50 CV. Hãy xóa một CV trước khi thêm.'));
            return;
        }
        setBusy(true);
        setError('');
        try {
            await save(next);
            setModal(null);
        } catch {
            setError(i18n.t('Không lưu được CV. Kiểm tra kết nối hoặc bộ nhớ và thử lại.'));
        } finally {
            setBusy(false);
        }
    }
    function store(cv: Cv) {
        const updated = { ...cv, id: cv.id || crypto.randomUUID(), updated: Date.now() };
        return commit({ primary: primary || updated.id, items: [updated, ...items.filter((i) => i.id !== updated.id)] });
    }
    const remaining = items.filter((i) => i.id !== selected?.id);
    const doc = (cv: Cv) => <Document cv={cv} avatar={avatar} />;
    const titles = {
        edit: selected?.id ? i18n.t('Chỉnh sửa CV') : i18n.t('Tạo CV mới'),
        templates: i18n.t('Mẫu CV'),
        preview: selected?.title || '',
        menu: selected?.title || '',
        delete: i18n.t('Xóa CV?'),
    };
    return (
        <>
            {header?.(() => setModal('templates'))}
            <div className="cv-lib">
                <div className="cv-row cv-intro">
                    <h1>{i18n.t('Thư viện CV')}</h1>
                    <button type="button" className="cv-primary" onClick={() => create()}>
                        <Plus size={21} />
                        {i18n.t('Tạo CV mới')}
                    </button>
                </div>
                <div className="cv-banner">
                    <div className="cv-meter" role="progressbar" aria-label={i18n.t('Mức độ hoàn thiện hồ sơ')} aria-valuenow={score} aria-valuemin={0} aria-valuemax={100}>
                        <svg viewBox="0 0 110 110" fill="none" strokeWidth="9">
                            <circle cx="55" cy="55" r="49" stroke="var(--color-line)" />
                            <circle cx="55" cy="55" r="49" pathLength="100" strokeDasharray={`${score} 100`} strokeLinecap="round" stroke="var(--color-ember)" transform="rotate(-90 55 55)" />
                        </svg>
                        {score}%
                    </div>
                    <div>
                        <h2>{i18n.t('Độ hoàn thiện hồ sơ')}</h2>
                        <p>
                            {missing.length
                                ? local
                                    ? i18n.t('Cần bổ sung: {{value}}.', { value: missing.map((item) => i18n.t(item)).join(', ') })
                                    : i18n.t('Còn {{length}} mục cần bổ sung để hoàn thiện hồ sơ của bạn.', { length: missing.length })
                                : i18n.t('Bạn đã hoàn thiện tất cả các mục trong hồ sơ.')}
                        </p>
                        <button type="button" onClick={() => (missing.length === 1 && missing[0] === 'CV' ? create() : editProfile())}>
                            {missing.length ? i18n.t('Hoàn thiện hồ sơ') : i18n.t('Xem hồ sơ')} <ArrowRight size={18} />
                        </button>
                    </div>
                    <Artwork />
                </div>
                <div className="cv-row cv-toolbar">
                    <h2>
                        {i18n.t('CV của tôi')} <span>{items.length}</span>
                    </h2>
                    <div className="cv-controls">
                        <label>
                            <ArrowDownWideNarrow size={18} />
                            <select aria-label={i18n.t('Sắp xếp CV')} value={sort} onChange={(e) => setSort(e.target.value)}>
                                <option value="new">{i18n.t('Mới nhất')}</option>
                                <option value="old">{i18n.t('Cũ nhất')}</option>
                                <option value="name">{i18n.t('Tên A–Z')}</option>
                            </select>
                            <ChevronDown size={16} />
                        </label>
                        <div>
                            <button type="button" onClick={() => setList(false)} aria-label={i18n.t('Dạng lưới')} aria-pressed={!list}>
                                <LayoutGrid size={18} />
                            </button>
                            <button type="button" onClick={() => setList(true)} aria-label={i18n.t('Danh sách')} aria-pressed={list}>
                                <List size={20} />
                            </button>
                        </div>
                    </div>
                </div>
                {!items.length && (
                    <button type="button" className="cv-empty" onClick={() => create()}>
                        <Plus />
                        {i18n.t('Tạo CV đầu tiên từ hồ sơ của bạn')}
                    </button>
                )}
                <div className={'cv-cards' + (list ? ' cv-list' : '')}>
                    {sorted.map((c) => (
                        <article key={c.id} className={'cv-card cv-bg' + c.template}>
                            <button
                                type="button"
                                className="cv-thumb"
                                aria-label={'Xem ' + c.title}
                                onClick={() => {
                                    select(c);
                                    setModal('preview');
                                }}
                            >
                                <div aria-hidden="true" className="cv-sheet">
                                    {doc(c)}
                                </div>
                            </button>
                            {c.id === primary && (
                                <span className="cv-default">
                                    <Star size={14} fill="currentColor" />
                                    {i18n.t('Mặc định')}
                                </span>
                            )}
                            <div className="cv-info">
                                <button
                                    type="button"
                                    onClick={() => {
                                        select(c);
                                        setModal('edit');
                                    }}
                                >
                                    {c.title}
                                </button>
                                <small>
                                    {i18n.t('Cập nhật')} {new Date(c.updated).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' })}
                                </small>
                            </div>
                            <button
                                type="button"
                                className="cv-more"
                                aria-label={i18n.t('Tùy chọn ') + c.title}
                                onClick={() => {
                                    select(c);
                                    setModal('menu');
                                }}
                            >
                                <Ellipsis />
                            </button>
                        </article>
                    ))}
                </div>
                {local && (
                    <p className="cv-note">
                        {i18n.t('CV chỉ lưu trên trình duyệt này, kể cả sau khi đăng xuất. Không lưu trên máy dùng chung. Để ứng tuyển, hãy lưu CV dạng PDF rồi tải lên hồ sơ bên dưới.')}
                    </p>
                )}
            </div>
            {modal && (
                <Dialog title={titles[modal]} onClose={close} size={modal === 'preview' ? 'xl' : modal === 'templates' ? 'lg' : modal === 'menu' || modal === 'delete' ? 'sm' : 'md'}>
                    {modal === 'templates' && (
                        <div className="cv-templates">
                            {templates.map((t, i) => (
                                <button type="button" key={t} onClick={() => create(i)}>
                                    <div className="cv-sheet">
                                        {doc({
                                            ...profile,
                                            template: i,
                                            title: '',
                                            id: '',
                                            photo: true,
                                            updated: 0,
                                            name: profile.name || i18n.t('Họ và tên'),
                                            position: profile.position || i18n.t('Vị trí ứng tuyển'),
                                            bio: profile.bio || i18n.t('Mục tiêu nghề nghiệp'),
                                            education: i18n.t('Trường đại học'),
                                            work: i18n.t('Tên công ty\nVị trí • Thời gian làm việc'),
                                        })}
                                    </div>
                                    {i18n.t(t)}
                                </button>
                            ))}
                        </div>
                    )}
                    {selected && modal === 'edit' && (
                        <form
                            className="cv-form"
                            onSubmit={(e) => {
                                e.preventDefault();
                                const data = new FormData(e.currentTarget);
                                void store({
                                    ...selected,
                                    ...readFields(data),
                                    title: String(data.get('title')).trim(),
                                    work: String(data.get('work')),
                                    education: String(data.get('education')),
                                    template: Number(data.get('template')),
                                    photo: data.has('photo'),
                                });
                            }}
                        >
                            <label>
                                {i18n.t('Tên CV')}
                                <input required pattern=".*\S.*" maxLength={100} name="title" placeholder={i18n.t('Ví dụ: Product Designer')} defaultValue={selected.title} />
                            </label>
                            <label>
                                {i18n.t('Mẫu CV')}
                                <select name="template" defaultValue={selected.template}>
                                    {templates.map((t, i) => (
                                        <option key={t} value={i}>
                                            {i18n.t(t)}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            {avatar && (
                                <label>
                                    <input type="checkbox" name="photo" defaultChecked={selected.photo} /> {i18n.t('Dùng ảnh hồ sơ (trừ mẫu Tối giản)')}
                                </label>
                            )}
                            <PersonalFields initial={selected} />
                            <label>
                                {i18n.t('Kinh nghiệm làm việc')}
                                <textarea rows={6} name="work" maxLength={5000} defaultValue={selected.work} placeholder={i18n.t('Cách mỗi công việc bằng một dòng trống')} />
                            </label>
                            <label>
                                {i18n.t('Học vấn')}
                                <textarea name="education" maxLength={5000} defaultValue={selected.education} />
                            </label>
                            <button type="submit" className="cv-primary" disabled={busy}>
                                {i18n.t('Lưu CV')}
                            </button>
                        </form>
                    )}
                    {selected && modal === 'menu' && (
                        <div className="cv-actions">
                            <button type="button" onClick={() => setModal('preview')}>
                                <Eye />
                                {i18n.t('Xem và tải PDF')}
                            </button>
                            <button type="button" onClick={() => setModal('edit')}>
                                <Pencil />
                                {i18n.t('Chỉnh sửa')}
                            </button>
                            <button type="button" disabled={busy} onClick={() => void store({ ...selected, id: '', title: selected.title.slice(0, 89) + i18n.t(' (Bản sao)') })}>
                                <Copy />
                                {i18n.t('Nhân bản')}
                            </button>
                            {selected.id !== primary && (
                                <button type="button" disabled={busy} onClick={() => void commit({ items, primary: selected.id })}>
                                    <Star />
                                    {i18n.t('Đặt làm mặc định')}
                                </button>
                            )}
                            <button type="button" onClick={() => setModal('delete')}>
                                <Trash2 />
                                {i18n.t('Xóa CV')}
                            </button>
                        </div>
                    )}
                    {selected && modal === 'delete' && (
                        <>
                            <p>{i18n.t('Bạn có chắc muốn xóa “{{title}}”? Không thể hoàn tác thao tác này.', { title: selected.title })}</p>
                            <div className="cv-row">
                                <button type="button" onClick={close}>
                                    {i18n.t('Hủy')}
                                </button>
                                <button
                                    type="button"
                                    disabled={busy}
                                    className="cv-primary"
                                    onClick={() => void commit({ items: remaining, primary: selected.id === primary ? remaining[0]?.id || '' : primary })}
                                >
                                    {i18n.t('Xóa CV')}
                                </button>
                            </div>
                        </>
                    )}
                    {selected && modal === 'preview' && (
                        <>
                            <div className="cv-row">
                                <button type="button" onClick={() => setModal('edit')}>
                                    {i18n.t('Chỉnh sửa')}
                                </button>
                                <button type="button" className="cv-primary" onClick={() => window.print()}>
                                    <Printer size={18} />
                                    {i18n.t('In / Lưu PDF')}
                                </button>
                            </div>
                            <div className="cv-sheet">{doc(selected)}</div>
                            {createPortal(<div className="cv-print">{doc(selected)}</div>, document.body)}
                        </>
                    )}
                    {error && <p role="alert">{error}</p>}
                </Dialog>
            )}
        </>
    );
}
