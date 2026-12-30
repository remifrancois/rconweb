import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { onSessionLost } from "@/lib/api";
import { I18nProvider } from "@/lib/i18n";
import { App } from "./App";
import "./index.css";
import { initSkin } from "@/lib/skin";
import { initTextSize } from "@/lib/text-size";

initTextSize();
initSkin();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
  },
});

// Back to the sign-in page as soon as the panel says the session is over.
onSessionLost(() => void queryClient.invalidateQueries({ queryKey: ["auth"] }));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <ThemeProvider attribute="class" defaultTheme="dark" enableSystem storageKey="rcon.theme" disableTransitionOnChange>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider delayDuration={300}>
            <BrowserRouter>
              <App />
            </BrowserRouter>
            <Toaster position="bottom-right" />
          </TooltipProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </I18nProvider>
  </StrictMode>,
);
