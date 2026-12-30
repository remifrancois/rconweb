import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";

/** Navigation state that asks a list page to open its "new" dialog on arrival. */
export const CREATE_INTENT = { create: true } as const;

/** True when the page was opened with CREATE_INTENT. The state is cleared so reload and Back do not reopen the dialog. */
export function useCreateIntent(): boolean {
  const { state, pathname } = useLocation();
  const navigate = useNavigate();
  const [create] = useState(() => (state as { create?: boolean } | null)?.create === true);
  useEffect(() => {
    if (create) void navigate(pathname, { replace: true, state: null });
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return create;
}
