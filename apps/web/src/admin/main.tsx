import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import "../index.css";
import { RequireAdmin } from "./auth";
import { DashboardPage } from "./DashboardPage";
import { LoginPage } from "./LoginPage";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

// 本番は管理用サブドメインの直下、開発時は Vite の /admin/ 配下で動かす
const router = createBrowserRouter(
  [
    { path: "/login", element: <LoginPage /> },
    { element: <RequireAdmin />, children: [{ path: "/", element: <DashboardPage /> }] },
  ],
  { basename: import.meta.env.DEV ? "/admin" : "/" },
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
