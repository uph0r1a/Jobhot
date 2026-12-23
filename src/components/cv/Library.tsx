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
                    {labels[k]}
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
            setError('Thư viện đã có 50 CV. Hãy xóa một CV trước khi thêm.');
            return;
        }
        setBusy(true);
        setError('');
        try {
            await save(next);
            setModal(null);
        } catch {
            setError('Không lưu được CV. Kiểm tra kết nối hoặc bộ nhớ và thử lại.');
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
    const titles = { edit: selected?.id ? 'Chỉnh sửa CV' : 'Tạo CV mới', templates: 'Mẫu CV', preview: selected?.title || '', menu: selected?.title || '', delete: 'Xóa CV?' };
    return (
        <>
            {header?.(() => setModal('templates'))}
            <div className="cv-lib">
                <div className="cv-row cv-intro">
                    <h1>Thư viện CV</h1>
                    <button type="button" className="cv-primary" onClick={() => create()}>
                        <Plus size={21} />
                        Tạo CV mới
                    </button>
                </div>
                <div className="cv-banner">
                    <div className="cv-meter" role="progressbar" aria-label="Mức độ hoàn thiện hồ sơ" aria-valuenow={score} aria-valuemin={0} aria-valuemax={100}>
                        <svg viewBox="0 0 110 110" fill="none" strokeWidth="9">
                            <circle cx="55" cy="55" r="49" stroke="var(--color-line)" />
                            <circle cx="55" cy="55" r="49" pathLength="100" strokeDasharray={`${score} 100`} strokeLinecap="round" stroke="var(--color-ember)" transform="rotate(-90 55 55)" />
                        </svg>
                        {score}%
                    </div>
                    <div>
                        <h2>Độ hoàn thiện hồ sơ</h2>
                        <p>
                            {missing.length
                                ? local
                                    ? `Cần bổ sung: ${missing.join(', ')}.`
                                    : `Còn ${missing.length} mục cần bổ sung để hoàn thiện hồ sơ của bạn.`
                                : 'Bạn đã hoàn thiện tất cả các mục trong hồ sơ.'}
                        </p>
                        <button type="button" onClick={() => (missing.length === 1 && missing[0] === 'CV' ? create() : editProfile())}>
                            {missing.length ? 'Hoàn thiện hồ sơ' : 'Xem hồ sơ'} <ArrowRight size={18} />
                        </button>
                    </div>
                    <Artwork />
                </div>
                <div className="cv-row cv-toolbar">
                    <h2>
                        CV của tôi <span>{items.length}</span>
                    </h2>
                    <div className="cv-controls">
                        <label>
                            <ArrowDownWideNarrow size={18} />
                            <select aria-label="Sắp xếp CV" value={sort} onChange={(e) => setSort(e.target.value)}>
                                <option value="new">Mới nhất</option>
                                <option value="old">Cũ nhất</option>
                                <option value="name">Tên A–Z</option>
                            </select>
                            <ChevronDown size={16} />
                        </label>
                        <div>
                            <button type="button" onClick={() => setList(false)} aria-label="Dạng lưới" aria-pressed={!list}>
                                <LayoutGrid size={18} />
                            </button>
                            <button type="button" onClick={() => setList(true)} aria-label="Danh sách" aria-pressed={list}>
                                <List size={20} />
                            </button>
                        </div>
                    </div>
                </div>
                {!items.length && (
                    <button type="button" className="cv-empty" onClick={() => create()}>
                        <Plus />
                        Tạo CV đầu tiên từ hồ sơ của bạn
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
                                    Mặc định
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
                                <small>Cập nhật {new Date(c.updated).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' })}</small>
                            </div>
                            <button
                                type="button"
                                className="cv-more"
                                aria-label={'Tùy chọn ' + c.title}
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
                    <p className="cv-note">CV chỉ lưu trên trình duyệt này, kể cả sau khi đăng xuất. Không lưu trên máy dùng chung. Để ứng tuyển, hãy lưu CV dạng PDF rồi tải lên hồ sơ bên dưới.</p>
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
                                            name: profile.name || 'Họ và tên',
                                            position: profile.position || 'Vị trí ứng tuyển',
                                            bio: profile.bio || 'Mục tiêu nghề nghiệp',
                                            education: 'Trường đại học',
                                            work: 'Tên công ty\nVị trí • Thời gian làm việc',
                                        })}
                                    </div>
                                    {t}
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
                                Tên CV
                                <input required pattern=".*\S.*" maxLength={100} name="title" placeholder="Ví dụ: Product Designer" defaultValue={selected.title} />
                            </label>
                            <label>
                                Mẫu CV
                                <select name="template" defaultValue={selected.template}>
                                    {templates.map((t, i) => (
                                        <option key={t} value={i}>
                                            {t}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            {avatar && (
                                <label>
                                    <input type="checkbox" name="photo" defaultChecked={selected.photo} /> Dùng ảnh hồ sơ (trừ mẫu Tối giản)
                                </label>
                            )}
                            <PersonalFields initial={selected} />
                            <label>
                                Kinh nghiệm làm việc
                                <textarea rows={6} name="work" maxLength={5000} defaultValue={selected.work} placeholder="Cách mỗi công việc bằng một dòng trống" />
                            </label>
                            <label>
                                Học vấn
                                <textarea name="education" maxLength={5000} defaultValue={selected.education} />
                            </label>
                            <button type="submit" className="cv-primary" disabled={busy}>
                                Lưu CV
                            </button>
                        </form>
                    )}
                    {selected && modal === 'menu' && (
                        <div className="cv-actions">
                            <button type="button" onClick={() => setModal('preview')}>
                                <Eye />
                                Xem và tải PDF
                            </button>
                            <button type="button" onClick={() => setModal('edit')}>
                                <Pencil />
                                Chỉnh sửa
                            </button>
                            <button type="button" disabled={busy} onClick={() => void store({ ...selected, id: '', title: selected.title.slice(0, 89) + ' (Bản sao)' })}>
                                <Copy />
                                Nhân bản
                            </button>
                            {selected.id !== primary && (
                                <button type="button" disabled={busy} onClick={() => void commit({ items, primary: selected.id })}>
                                    <Star />
                                    Đặt làm mặc định
                                </button>
                            )}
                            <button type="button" onClick={() => setModal('delete')}>
                                <Trash2 />
                                Xóa CV
                            </button>
                        </div>
                    )}
                    {selected && modal === 'delete' && (
                        <>
                            <p>Bạn có chắc muốn xóa “{selected.title}”? Không thể hoàn tác thao tác này.</p>
                            <div className="cv-row">
                                <button type="button" onClick={close}>
                                    Hủy
                                </button>
                                <button
                                    type="button"
                                    disabled={busy}
                                    className="cv-primary"
                                    onClick={() => void commit({ items: remaining, primary: selected.id === primary ? remaining[0]?.id || '' : primary })}
                                >
                                    Xóa CV
                                </button>
                            </div>
                        </>
                    )}
                    {selected && modal === 'preview' && (
                        <>
                            <div className="cv-row">
                                <button type="button" onClick={() => setModal('edit')}>
                                    Chỉnh sửa
                                </button>
                                <button type="button" className="cv-primary" onClick={() => window.print()}>
                                    <Printer size={18} />
                                    In / Lưu PDF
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
