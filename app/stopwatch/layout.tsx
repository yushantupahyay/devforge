import { toolMetadata, ToolJsonLd } from "../lib/tool-seo";

export const metadata = toolMetadata("/stopwatch");

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ToolJsonLd path="/stopwatch" />
      {children}
    </>
  );
}
