import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import "../index.css";
import { GenrePage } from "./GenrePage";
import { Layout } from "./Layout";
import { NotFoundPage } from "./NotFoundPage";
import { SearchPage } from "./SearchPage";
import { TopPage } from "./TopPage";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 60_000 } },
});

// 店舗詳細（#11）はこの下に足していく
const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <TopPage /> },
      { path: "/genres", element: <GenrePage /> },
      { path: "/shops", element: <SearchPage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
