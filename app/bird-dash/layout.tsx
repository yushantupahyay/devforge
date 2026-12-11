import { toolMetadata, ToolJsonLd } from "../lib/tool-seo";

export const metadata = toolMetadata("/bird-dash");

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ToolJsonLd path="/bird-dash" />
      {children}
    </>
  );
}
