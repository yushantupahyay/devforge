import { toolMetadata, ToolJsonLd } from "../lib/tool-seo";

export const metadata = toolMetadata("/text-tools");

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ToolJsonLd path="/text-tools" />
      {children}
    </>
  );
}
