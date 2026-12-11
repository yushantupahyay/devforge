import { toolMetadata, ToolJsonLd } from "../lib/tool-seo";

export const metadata = toolMetadata("/video-to-audio");

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ToolJsonLd path="/video-to-audio" />
      {children}
    </>
  );
}
