import figma from './assets/figma.svg';
import google from './assets/google.svg';
import slack from './assets/slack.svg';
import notion from './assets/notion.svg';
import github from './assets/github.svg';
import linkedin from './assets/linkedin.svg';
import trello from './assets/trello.svg';
import facebook from './assets/facebook.svg';
import aws from './assets/amazonwebservices.svg';
export const brands = { Figma: figma, Google: google, Slack: slack, Notion: notion, GitHub: github, LinkedIn: linkedin, Trello: trello, Facebook: facebook, AWS: aws };
export const tones = { 'Đang xét': 'info', 'Phỏng vấn': 'success', 'Đã ứng tuyển': 'warn', 'Từ chối': 'danger', 'Đã rút đơn': 'neutral', 'Đã tuyển': 'success', 'Phù hợp': 'success' };
export type Status = keyof typeof tones;
export type Job = { id: number; company: keyof typeof brands; title: string; city: string; date: string; status: Status | null; saved: boolean };
const rows: [keyof typeof brands, string, string, Status | null][] = [
    ['Figma', 'Senior Product Designer', 'TP. Hồ Chí Minh', 'Phỏng vấn'],
    ['Google', 'UX/UI Designer', 'Hà Nội', 'Đang xét'],
    ['Slack', 'Product Designer', 'Từ xa', 'Đã ứng tuyển'],
    ['Notion', 'UX Researcher', 'TP. Hồ Chí Minh', 'Đang xét'],
    ['GitHub', 'Senior UI Designer', 'Từ xa', 'Từ chối'],
    ['LinkedIn', 'Product Design Lead', 'Hà Nội', 'Phỏng vấn'],
    ['Trello', 'Interaction Designer', 'Đà Nẵng', 'Đã ứng tuyển'],
    ['Facebook', 'Visual Designer', 'TP. Hồ Chí Minh', 'Đang xét'],
    ['AWS', 'Design Manager', 'Hà Nội', 'Từ chối'],
    ['Google', 'Design Systems Designer', 'Từ xa', 'Phù hợp'],
    ['Figma', 'UX Writer', 'Hà Nội', 'Đã rút đơn'],
    ['Slack', 'UI Designer', 'Đà Nẵng', 'Đã tuyển'],
    ['Notion', 'Brand Designer', 'Từ xa', null],
    ['Figma', 'Design Engineer', 'TP. Hồ Chí Minh', null],
    ['Google', 'UX Engineer', 'Hà Nội', null],
    ['GitHub', 'Staff Product Designer', 'Từ xa', null],
];
export const jobs: Job[] = rows.map(([company, title, city, status], id) => ({ id, title, company, city, status, date: `${24 - id}/06/2026`, saved: [1, 4, 8, 12, 13].includes(id) }));
export const pages = {
    applications: 'Việc làm của tôi',
    saved: 'Việc làm của tôi',
    profile: 'Việc làm của tôi',
    jobs: 'Tìm việc làm',
    companies: 'Công ty',
    employer: 'Nhà tuyển dụng',
    pipeline: 'Nhà tuyển dụng',
    company: 'Nhà tuyển dụng',
    admin: 'Quản trị',
    users: 'Quản trị',
    login: 'Đăng nhập',
    register: 'Đăng ký',
    forgot: 'Quên mật khẩu',
    privacy: 'Quyền riêng tư',
    terms: 'Điều khoản sử dụng',
    cookies: 'Tùy chọn cookie',
    '403': 'Không có quyền truy cập',
    '404': 'Không tìm thấy trang',
    '500': 'Lỗi hệ thống',
};
export type Page = keyof typeof pages;
export type Go = (p: Page) => void;
export type Notify = (text: string) => void;
