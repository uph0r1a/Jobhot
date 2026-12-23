import {
    Banknote,
    BookOpen,
    Briefcase,
    Building2,
    ChartColumn,
    Code,
    Dna,
    FlaskConical,
    Folder,
    Gamepad2,
    HardHat,
    HeartPulse,
    Landmark,
    Leaf,
    Megaphone,
    Microscope,
    Monitor,
    Package,
    Palette,
    Phone,
    Plane,
    Ruler,
    Scale,
    Truck,
    Users,
    Utensils,
    type LucideIcon,
} from 'lucide-react';

/**
 * Category icons (UI-04). The database stores a KEY (`code`, `megaphone`…), never an emoji; this is the one place that turns a key into a drawing, from the one
 * icon set the app uses (lucide). The same keys are in `backend/src/JobHot.Application/Admin/CategoryIcons.cs` (what the API accepts) and in
 * `backend/db/008_category_icon_keys.sql` (the old emoji mapped to keys); `scripts/category-icons.test.mjs` fails when the three lists differ.
 * Icons are imported by name, not looked up dynamically, so the bundle holds only these.
 */
export interface CategoryIconOption {
    key: string;
    /** What a screen reader says for the picker button (Vietnamese). */
    label: string;
    Icon: LucideIcon;
}

export const CATEGORY_ICON_OPTIONS: readonly CategoryIconOption[] = [
    { key: 'code', label: 'Công nghệ', Icon: Code },
    { key: 'megaphone', label: 'Marketing', Icon: Megaphone },
    { key: 'palette', label: 'Thiết kế', Icon: Palette },
    { key: 'banknote', label: 'Tài chính', Icon: Banknote },
    { key: 'heart-pulse', label: 'Y tế', Icon: HeartPulse },
    { key: 'book-open', label: 'Giáo dục', Icon: BookOpen },
    { key: 'hard-hat', label: 'Xây dựng', Icon: HardHat },
    { key: 'truck', label: 'Vận tải', Icon: Truck },
    { key: 'users', label: 'Nhân sự', Icon: Users },
    { key: 'briefcase', label: 'Kinh doanh', Icon: Briefcase },
    { key: 'phone', label: 'Chăm sóc khách hàng', Icon: Phone },
    { key: 'landmark', label: 'Hành chính', Icon: Landmark },
    { key: 'microscope', label: 'Nghiên cứu', Icon: Microscope },
    { key: 'scale', label: 'Pháp lý', Icon: Scale },
    { key: 'plane', label: 'Du lịch', Icon: Plane },
    { key: 'utensils', label: 'Nhà hàng', Icon: Utensils },
    { key: 'package', label: 'Kho vận', Icon: Package },
    { key: 'leaf', label: 'Nông nghiệp', Icon: Leaf },
    { key: 'ruler', label: 'Kiến trúc', Icon: Ruler },
    { key: 'gamepad-2', label: 'Trò chơi', Icon: Gamepad2 },
    { key: 'folder', label: 'Khác', Icon: Folder },
    { key: 'monitor', label: 'Máy tính', Icon: Monitor },
    { key: 'chart-column', label: 'Thống kê', Icon: ChartColumn },
    { key: 'dna', label: 'Sinh học', Icon: Dna },
    { key: 'building-2', label: 'Ngân hàng', Icon: Building2 },
    { key: 'flask-conical', label: 'Hóa học', Icon: FlaskConical },
];

export const DEFAULT_CATEGORY_ICON = 'folder';

const BY_KEY = new Map(CATEGORY_ICON_OPTIONS.map((option) => [option.key, option]));

/** The option for a stored value; an empty, unknown or legacy (emoji) value shows the default folder instead of breaking the screen. */
export const categoryIconOption = (key: string | null | undefined): CategoryIconOption => BY_KEY.get(key ?? '') ?? BY_KEY.get(DEFAULT_CATEGORY_ICON)!;

export const CategoryIcon = ({ icon, className = 'size-5' }: { icon: string | null | undefined; className?: string }) => {
    const { Icon } = categoryIconOption(icon);
    return <Icon className={className} aria-hidden="true" />;
};
