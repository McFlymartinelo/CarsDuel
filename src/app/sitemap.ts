import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/auth/inscription", "/auth/login", "/mentions-legales", "/confidentialite", "/conditions"].map(
    (path) => ({ url: `${siteUrl()}${path}` }),
  );
}
