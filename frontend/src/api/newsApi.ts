import { http } from "./http";

export interface NewsEntry {
  id: string;
  version: string;
  title: string;
  kind: "release" | "snapshot";
  kindLabel: string;
  date: string;
  excerpt: string;
  highlights: string[];
  imageUrl: string | null;
  articleUrl: string;
}

export interface NewsFeed {
  source: "mojang" | "unavailable";
  featured: NewsEntry | null;
  entries: NewsEntry[];
}

export const newsApi = {
  feed: (): Promise<NewsFeed> => http.get("/api/v1/news"),
};
