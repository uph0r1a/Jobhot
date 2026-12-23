import { useState } from 'react';
import { Plus, Search } from 'lucide-react';
import Dialog from '../../components/ui/Dialog';
import { jobs, tones, type Page, type Notify } from './data';
const groups = {
    employer: { title: 'Tin tuyển dụng', columns: ['Vị trí', 'Địa điểm'], states: ['Đang tuyển', 'Bản nháp', 'Đã đóng'] },
    pipeline: { title: 'Ứng viên', columns: ['Ứng viên', 'Vị trí'], states: Object.keys(tones).filter((x) => x !== 'Đã rút đơn') },
    admin: { title: 'Kiểm duyệt', columns: ['Tin tuyển dụng', 'Công ty'], states: ['Chờ duyệt', 'Đã duyệt', 'Từ chối'] },
    users: { title: 'Tài khoản', columns: ['Họ và tên', 'Vai trò'], states: ['Hoạt động', 'Đã khóa'] },
};
type Group = keyof typeof groups;
type Entry = { id: number; name: string; meta: string; state: string; description: string };
const names = ['Nguyễn Minh Anh', 'Trần Văn Minh', 'Lê Thảo Vy', 'Nguyễn Thanh Tùng', 'Đỗ Hoàng Anh', 'Hồ Mỹ Linh', 'Phạm Gia Huy', 'Vũ Lan Chi'];
function seed(group: Group): Entry[] {
    return names.map((name, i) => {
        const j = jobs[i]!;
        return {
            id: i + 1,
            name: group === 'pipeline' || group === 'users' ? name : j.title,
            meta: group === 'employer' ? j.city : group === 'pipeline' ? j.title : group === 'admin' ? j.company : i % 3 ? 'Ứng viên' : 'Nhà tuyển dụng',
            state: groups[group].states[i % 4 === 3 ? 1 : 0]!,
            description: group === 'users' ? `member${i + 1}@example.com` : group === 'pipeline' ? `Ứng tuyển ngày ${j.date} · ${j.city}` : 'Thiết kế trải nghiệm số và phát triển hệ thống giao diện.',
        };
    });
}
export default function Workspace({ page, notify }: { page: Page; notify: Notify }) {
    const group: Group = page === 'pipeline' || page === 'admin' || page === 'users' ? page : 'employer';
    const config = groups[group];
    const [records, save] = useState(() => ({ employer: seed('employer'), pipeline: seed('pipeline'), admin: seed('admin'), users: seed('users') }));
    const [company, store] = useState({ name: 'Studio Mộc', url: 'https://example.com', description: 'Thiết kế sản phẩm số tại TP. Hồ Chí Minh.' });
    const [draft, set] = useState<Entry | null>(null),
        [confirmation, ask] = useState(false),
        [filters, setFilters] = useState<Partial<Record<Group, { q: string; filter: string }>>>({});
    const { q, filter } = filters[group] ?? { q: '', filter: '' };
    const search = (q: string) => setFilters((prev) => ({ ...prev, [group]: { q, filter: prev[group]?.filter ?? '' } }));
    const select = (filter: string) => setFilters((prev) => ({ ...prev, [group]: { filter, q: prev[group]?.q ?? '' } }));
    const rows = records[group].filter((r) => (r.name + ' ' + r.meta).toLowerCase().includes(q.toLowerCase()) && (!filter || r.state === filter));
    function close() {
        set(null);
        ask(false);
    }
    function commit(entry: Entry) {
        const old = records[group];
        save({ ...records, [group]: entry.id ? old.map((r) => (r.id === entry.id ? entry : r)) : [{ ...entry, id: old.length + 1 }, ...old] });
        notify('Đã cập nhật ' + config.title.toLowerCase());
        close();
    }
    if (page === 'company')
        return (
            <form
                className="panel form profile"
                onSubmit={(e) => {
                    e.preventDefault();
                    const data = new FormData(e.currentTarget);
                    store({ name: String(data.get('name')), url: String(data.get('url')), description: String(data.get('description')) });
                    notify('Đã lưu thông tin công ty');
                }}
            >
                <h2>Thông tin công ty</h2>
                <label>
                    Tên công ty
                    <input required name="name" defaultValue={company.name} />
                </label>
                <label>
                    Website
                    <input required type="url" name="url" defaultValue={company.url} />
                </label>
                <label>
                    Giới thiệu
                    <textarea required name="description" defaultValue={company.description} />
                </label>
                <button type="submit" className="btn primary">
                    Lưu thay đổi
                </button>
            </form>
        );
    return (
        <>
            <div className="toolbar">
                <label className="control find">
                    <Search />
                    <input type="search" aria-label="Tìm kiếm" placeholder={'Tìm ' + config.title.toLowerCase() + '...'} value={q} onChange={(e) => search(e.target.value)} />
                </label>
                <select className="btn" aria-label="Lọc trạng thái" value={filter} onChange={(e) => select(e.target.value)}>
                    <option value="">Tất cả trạng thái</option>
                    {config.states.map((s) => (
                        <option key={s}>{s}</option>
                    ))}
                </select>
                {group === 'employer' && (
                    <button type="button" className="btn primary" onClick={() => set({ id: 0, name: '', meta: '', description: '', state: 'Bản nháp' })}>
                        <Plus />
                        Tạo tin
                    </button>
                )}
            </div>
            <section className="panel records">
                <div className="op headrow">
                    <span>
                        {config.columns[0]} ({rows.length})
                    </span>
                    <span>{config.columns[1]}</span>
                    <span>Trạng thái</span>
                    <span>Thao tác</span>
                </div>
                {rows.map((r) => (
                    <div className="op" key={r.id}>
                        <strong>{r.name}</strong>
                        <span>{r.meta}</span>
                        <span
                            className={
                                'badge ' +
                                (['Từ chối', 'Đã khóa', 'Đã đóng'].includes(r.state)
                                    ? 'danger'
                                    : ['Chờ duyệt', 'Bản nháp'].includes(r.state)
                                      ? 'warn'
                                      : ['Đang xét', 'Phỏng vấn'].includes(r.state)
                                        ? 'info'
                                        : 'success')
                            }
                        >
                            {r.state}
                        </span>
                        <button type="button" className="link" onClick={() => set(r)}>
                            {group === 'employer' ? 'Chỉnh sửa' : 'Xem xét'}
                        </button>
                    </div>
                ))}
                {!rows.length && (
                    <div className="center">
                        <h2>Không có kết quả</h2>
                        <button
                            type="button"
                            className="btn"
                            onClick={() => {
                                select('');
                                search('');
                            }}
                        >
                            Xóa bộ lọc
                        </button>
                    </div>
                )}
            </section>
            {draft && (
                <Dialog title={confirmation ? 'Xác nhận cập nhật' : !draft.id ? 'Tạo tin tuyển dụng' : config.title} onClose={close}>
                    <form
                        className="form"
                        onSubmit={(e) => {
                            e.preventDefault();
                            if (!confirmation && ['Đã đóng', 'Từ chối', 'Đã khóa'].includes(draft.state)) ask(true);
                            else commit(draft);
                        }}
                    >
                        {confirmation ? (
                            <p>
                                Chuyển “{draft.name}” sang trạng thái “{draft.state}”?
                            </p>
                        ) : (
                            <>
                                {group === 'employer' ? (
                                    <>
                                        <label>
                                            Vị trí
                                            <input required value={draft.name} onChange={(e) => set({ ...draft, name: e.target.value })} />
                                        </label>
                                        <label>
                                            Địa điểm
                                            <input required value={draft.meta} onChange={(e) => set({ ...draft, meta: e.target.value })} />
                                        </label>
                                        <label>
                                            Mô tả công việc
                                            <textarea required value={draft.description} onChange={(e) => set({ ...draft, description: e.target.value })} />
                                        </label>
                                    </>
                                ) : (
                                    <>
                                        <b>
                                            {draft.name} · {draft.meta}
                                        </b>
                                        <p>{draft.description}</p>
                                    </>
                                )}
                                <label>
                                    Trạng thái
                                    <select value={draft.state} onChange={(e) => set({ ...draft, state: e.target.value })}>
                                        {config.states.map((s) => (
                                            <option key={s}>{s}</option>
                                        ))}
                                    </select>
                                </label>
                            </>
                        )}
                        <div className="actions">
                            <button type="button" className="btn" onClick={close}>
                                Hủy
                            </button>
                            <button type="submit" className={'btn ' + (confirmation ? 'destructive' : 'primary')}>
                                {confirmation ? 'Xác nhận' : 'Lưu thay đổi'}
                            </button>
                        </div>
                    </form>
                </Dialog>
            )}
        </>
    );
}
