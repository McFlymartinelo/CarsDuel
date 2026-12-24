import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/garage", "/duel", "/shop", "/marketplace", "/leaderboard", "/compte", "/admin"],
    },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
