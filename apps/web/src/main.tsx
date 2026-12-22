import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider } from "@/lib/i18n";
import { App } from "./App";
import "./index.css";
import { initTextSize } from "@/lib/text-size";
import { STATIC_DEMO } from "@/lib/api";
import { DemoBanner } from "@/components/demo-banner";

initTextSize();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <ThemeProvider attribute="class" defaultTheme="dark" enableSystem storageKey="rcon.theme" disableTransitionOnChange>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider delayDuration={300}>
            {STATIC_DEMO ? (
              <>
                <DemoBanner />
                <div className="static-demo-body">
                  <BrowserRouter>
                    <App />
                  </BrowserRouter>
                </div>
              </>
            ) : (
              <BrowserRouter>
                <App />
              </BrowserRouter>
            )}
            <Toaster richColors position="bottom-right" />
          </TooltipProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </I18nProvider>
  </StrictMode>,
);
