import { useState } from 'react';
import { ArrowDownWideNarrow, Bookmark, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, FileText, MapPin, Search, SlidersHorizontal, Inbox } from 'lucide-react';
import Dialog from '../../components/ui/Dialog';
import { brands, tones, type Page, type Go, type Notify, type Job } from './data';
import avatar from './assets/avatar.jpg';
type Profile = { name: string; title: string; city: string; email: string; cv: string };
type Props = { page: Page; items: Job[]; setItems: (items: Job[]) => void; profile: Profile; setProfile: (p: Profile) => void; notify: Notify; go: Go };
function logo(job: Job) {
    return (
        <span className="company-logo">
            <img src={brands[job.company]} alt="" />
        </span>
    );
}
function badge(job: Job) {
    return job.status && <span className={'badge ' + tones[job.status]}>{job.status}</span>;
}
export default function Seeker({ page, items, setItems, profile, setProfile, notify, go }: Props) {
    const [query, search] = useState(''),
        [filter, select] = useState(''),
        [sort, order] = useState('Mới nhất'),
        [index, change] = useState(0),
        [selected, pick] = useState<Job | null>(null),
        [confirm, ask] = useState(false),
        [draft, edit] = useState(profile);
    const apps = page === 'applications',
        saved = page === 'saved',
        companies = page === 'companies';
    const list = items.filter((j) => (apps ? j.status : saved ? j.saved : true));
    const results = list.filter((j) => (!filter || (apps ? j.status : j.city) === filter) && `${j.title} ${j.company} ${j.city}`.toLowerCase().includes(query.trim().toLowerCase()));
    if (sort === 'Cũ nhất') results.reverse();
    if (sort === 'Tên công ty') results.sort((a, b) => a.company.localeCompare(b.company));
    const count = Math.ceil(results.length / 6);
    function close() {
        pick(null);
        ask(false);
    }
    function update(job: Job, changes: Partial<Job>, text: string) {
        setItems(items.map((j) => (j.id === job.id ? { ...job, ...changes } : j)));
        notify(text);
        close();
        if (results.length === index * 6 + 1 && index) change(index - 1);
    }
    if (page === 'profile')
        return (
            <form
                className="panel profile form"
                onSubmit={(e) => {
                    e.preventDefault();
                    setProfile(draft);
                    notify('Đã lưu hồ sơ');
                }}
            >
                <div className="line">
                    <img className="portrait" src={avatar} alt="" />
                    <div>
                        <h2>{profile.name}</h2>
                        <p>{profile.title}</p>
                    </div>
                </div>
                <div className="fields">
                    {(['name', 'email', 'title', 'city'] as const).map((k, i) => (
                        <label key={k}>
                            {['Họ và tên', 'Email', 'Chức danh', 'Nơi ở'][i]}
                            <input type={k === 'email' ? 'email' : 'text'} required value={draft[k]} onChange={(e) => edit({ ...draft, [k]: e.target.value })} />
                        </label>
                    ))}
                </div>
                <h3>CV của tôi</h3>
                <div className="line">
                    <FileText />
                    {draft.cv || 'Chưa có CV'}
                    {draft.cv && (
                        <button type="button" className="link" onClick={() => edit({ ...draft, cv: '' })}>
                            Gỡ CV
                        </button>
                    )}
                </div>
                <label>
                    Chọn CV mới (PDF, tối đa 5 MB)
                    <input
                        type="file"
                        accept="application/pdf"
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const valid = file.type === 'application/pdf' && file.size <= 5 * 1024 * 1024;
                            e.target.setCustomValidity(valid ? '' : 'Chọn tệp PDF không quá 5 MB');
                            if (valid) edit({ ...draft, cv: file.name });
                            else e.target.reportValidity();
                        }}
                    />
                </label>
                <p>Bản mẫu chỉ ghi nhớ tên tệp trong phiên xem.</p>
                <button type="submit" className="btn primary" disabled={draft === profile}>
                    Lưu thay đổi
                </button>
            </form>
        );
    return (
        <>
            <div className="toolbar">
                <label className="control find">
                    <Search />
                    <input
                        type="search"
                        aria-label="Tìm kiếm"
                        placeholder={companies ? 'Tìm công ty...' : 'Tìm theo vị trí, công ty...'}
                        value={query}
                        onChange={(e) => {
                            search(e.target.value);
                            change(0);
                        }}
                    />
                </label>
                <label className="control">
                    <SlidersHorizontal />
                    <span>{filter || (apps ? 'Tất cả trạng thái' : 'Địa điểm')}</span>
                    <ChevronDown />
                    <select
                        aria-label={apps ? 'Trạng thái' : 'Địa điểm'}
                        value={filter}
                        onChange={(e) => {
                            select(e.target.value);
                            change(0);
                        }}
                    >
                        <option value="">{apps ? 'Tất cả trạng thái' : 'Mọi địa điểm'}</option>
                        {(apps ? Object.keys(tones) : [...new Set(list.map((j) => j.city))]).map((v) => (
                            <option key={v}>{v}</option>
                        ))}
                    </select>
                </label>
                <label className="control">
                    <ArrowDownWideNarrow />
                    <span>{sort}</span>
                    <ChevronDown />
                    <select
                        aria-label="Sắp xếp"
                        value={sort}
                        onChange={(e) => {
                            order(e.target.value);
                            change(0);
                        }}
                    >
                        <option>Mới nhất</option>
                        <option>Cũ nhất</option>
                        <option>Tên công ty</option>
                    </select>
                </label>
            </div>
            {!results.length ? (
                <div className="panel center">
                    <Inbox />
                    <h2>{!list.length ? 'Chưa có việc làm' : 'Không có kết quả'}</h2>
                    <p>{!list.length ? 'Khám phá những vị trí phù hợp với bạn.' : 'Thử một từ khóa khác hoặc bỏ bộ lọc.'}</p>
                    <button
                        type="button"
                        className="btn primary"
                        onClick={() => {
                            if (!list.length) go('jobs');
                            search('');
                            select('');
                            change(0);
                        }}
                    >
                        {!list.length ? 'Tìm việc làm' : 'Xóa bộ lọc'}
                    </button>
                </div>
            ) : companies ? (
                <div className="cards">
                    {[...new Set(results.map((j) => j.company))].map((name) => {
                        const matches = results.filter((j) => j.company === name);
                        return (
                            <div className="panel form" key={name}>
                                {logo(matches[0]!)}
                                <h2>{name}</h2>
                                {matches.map((j) => (
                                    <button type="button" className="link" key={j.id} onClick={() => pick(j)}>
                                        {j.title}
                                    </button>
                                ))}
                            </div>
                        );
                    })}
                </div>
            ) : (
                <section className="panel records" aria-label={pagesLabel(page)}>
                    <div className="gridrow headrow">
                        <span>{apps ? 'Vị trí ứng tuyển' : 'Vị trí tuyển dụng'}</span>
                        <span>Địa điểm</span>
                        <span>{apps ? 'Ngày ứng tuyển' : 'Ngày đăng'}</span>
                        <span>{apps ? 'Trạng thái' : 'Ứng tuyển'}</span>
                    </div>
                    {results.slice(index * 6, index * 6 + 6).map((j) => (
                        <article key={j.id} className="gridrow record">
                            <button type="button" className="job" aria-label={`${j.title} ${j.company}`} onClick={() => pick(j)}>
                                {logo(j)}
                                <span>
                                    <strong>{j.title}</strong>
                                    <small>{j.company}</small>
                                </span>
                            </button>
                            <span className="place">
                                <MapPin />
                                {j.city}
                            </span>
                            <time>{j.date}</time>
                            <div className="status">
                                {badge(j) || (
                                    <button type="button" className="link" onClick={() => pick(j)}>
                                        Ứng tuyển
                                    </button>
                                )}
                            </div>
                            <button type="button" className="icon more" aria-label={'Chi tiết ' + j.title} onClick={() => pick(j)}>
                                <Ellipsis />
                            </button>
                        </article>
                    ))}
                    <div className="pagination">
                        <span>
                            Hiển thị {index * 6 + 1}–{Math.min(index * 6 + 6, results.length)} / {results.length} {apps ? 'đơn' : 'việc làm'}
                        </span>
                        <button type="button" aria-label="Trang trước" disabled={!index} onClick={() => change(index - 1)}>
                            <ChevronLeft />
                        </button>
                        {Array.from({ length: count }, (_, i) => (
                            <button type="button" key={i} aria-current={index === i ? 'page' : undefined} onClick={() => change(i)}>
                                {i + 1}
                            </button>
                        ))}
                        <button type="button" aria-label="Trang sau" disabled={index === count - 1} onClick={() => change(index + 1)}>
                            <ChevronRight />
                        </button>
                    </div>
                </section>
            )}
            {selected && (
                <Dialog title={confirm ? 'Rút đơn ứng tuyển?' : selected.title} onClose={close}>
                    <div className="form">
                        <div className="line">
                            {logo(selected)}
                            <div>
                                <b>{selected.company}</b>
                                <p>
                                    {selected.city} · {selected.date}
                                </p>
                            </div>
                        </div>
                        {confirm ? (
                            <>
                                <p>Bạn sẽ rút đơn cho vị trí {selected.title}. Bạn không thể hoàn tác thao tác này.</p>
                                <div className="actions">
                                    <button type="button" className="btn" onClick={() => ask(false)}>
                                        Hủy
                                    </button>
                                    <button type="button" className="btn destructive" onClick={() => update(selected, { status: 'Đã rút đơn' }, 'Đã rút đơn')}>
                                        Xác nhận rút
                                    </button>
                                </div>
                            </>
                        ) : (
                            <>
                                {badge(selected)}
                                <p>Toàn thời gian · Thiết kế trải nghiệm sản phẩm, phối hợp với đội ngũ kỹ thuật và nghiên cứu người dùng.</p>
                                <div className="line">
                                    <FileText />
                                    {profile.cv || 'Bạn cần bổ sung CV'}
                                </div>
                                <div className="actions">
                                    <button type="button" className="btn" onClick={() => update(selected, { saved: !selected.saved }, selected.saved ? 'Đã bỏ lưu' : 'Đã lưu việc làm')}>
                                        <Bookmark />
                                        {selected.saved ? 'Bỏ lưu' : 'Lưu việc'}
                                    </button>
                                    {!selected.status ? (
                                        profile.cv ? (
                                            <button
                                                type="button"
                                                className="btn primary"
                                                onClick={() => update(selected, { status: 'Đã ứng tuyển', date: new Date().toLocaleDateString('vi-VN') }, 'Đã gửi đơn mẫu')}
                                            >
                                                Gửi đơn mẫu
                                            </button>
                                        ) : (
                                            <button type="button" className="btn" onClick={() => go('profile')}>
                                                Thêm CV
                                            </button>
                                        )
                                    ) : (
                                        !['Đã tuyển', 'Đã rút đơn', 'Từ chối'].includes(selected.status) && (
                                            <button type="button" className="btn" onClick={() => ask(true)}>
                                                Rút đơn
                                            </button>
                                        )
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                </Dialog>
            )}
        </>
    );
}
function pagesLabel(page: Page) {
    return page === 'applications' ? 'Đơn ứng tuyển' : page === 'saved' ? 'Việc đã lưu' : 'Việc làm';
}
