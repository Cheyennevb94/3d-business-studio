import { AppProvider } from "@/lib/app-context";
export default function SetupLayout({ children }: { children: React.ReactNode }) {
  return <AppProvider>{children}</AppProvider>;
}
