import i18n from '../../i18n';
import Chip from '../ui/Chip';

/** NEW-126: an administrator has checked this employer. No icon: the first download has a 100 KB budget. */
const VerifiedBadge = () => <Chip tone="success">{i18n.t('Đã xác minh')}</Chip>;

export default VerifiedBadge;
