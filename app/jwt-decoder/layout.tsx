import { toolMetadata, ToolJsonLd } from "../lib/tool-seo";

export const metadata = toolMetadata("/jwt-decoder");

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ToolJsonLd path="/jwt-decoder" />
      {children}
    </>
  );
}
