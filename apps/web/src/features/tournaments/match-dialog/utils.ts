import { toast } from "sonner";

export const err = (e: unknown) => toast.error((e as Error).message);
