import * as z from 'zod/mini';
import { useRest } from './useRest';
import { EXPERIENCES, LOCATIONS } from '../components/employer/constants';
import { LEVELS, WORK_TYPES } from '../types/api';

const schema = z.object({ workTypes: z.array(z.string()), levels: z.array(z.string()), locations: z.array(z.string()), experiences: z.array(z.string()) });
const BUILT_IN = { workTypes: [...WORK_TYPES] as string[], levels: [...LEVELS] as string[], locations: [...LOCATIONS], experiences: [...EXPERIENCES] };

/** BUG-12: the server's lists. The built-in copy shows while they load or if the request fails. */
export const useJobOptions = () => useRest('/lookups/job-options', schema).data ?? BUILT_IN;
