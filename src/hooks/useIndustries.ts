import { useRestAll } from './useRestAll';
import * as schemas from '../lib/apiSchemas';

/** Shown while the categories load or if that fails; the seed's names plus "Khác". A test keeps it equal to the API's own fallback. */
const INDUSTRIES = [
    'Công nghệ thông tin',
    'Marketing / PR',
    'Thiết kế',
    'Tài chính / Kế toán',
    'Kinh doanh / Bán hàng',
    'Nhân sự',
    'Dịch vụ khách hàng',
    'Xây dựng',
    'Giáo dục / Đào tạo',
    'Y tế / Sức khoẻ',
    'Logistics / Vận tải',
    'Government',
    'Khác',
];

/** BUG-13: the industries are the server's categories, so an admin's rename or addition reaches every form. */
export const useIndustries = (): string[] => {
    const { data } = useRestAll('/categories', schemas.category);
    return data?.length ? [...data.map((category) => category.name).filter((name) => name !== 'Khác'), 'Khác'] : INDUSTRIES;
};
