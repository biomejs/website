import { defineCollection } from "astro:content";
import { docsLoader, i18nLoader } from "@astrojs/starlight/loaders";
import { docsSchema, i18nSchema } from "@astrojs/starlight/schema";
import { file } from "astro/loaders";
import { z } from "astro/zod";
import { blogSchema } from "starlight-blog/schema";
import { changelogsLoader } from "starlight-changelogs/loader";

export const collections = {
	docs: defineCollection({
		loader: docsLoader({
			generateId: ({ entry }) =>
				entry.replace(/^en\//, "").replace(/\.mdx?$/, ""),
		}),
		schema: docsSchema({
			extend: (context) =>
				blogSchema(context).extend({
					localized: z.boolean().default(true),
				}),
		}),
	}),
	users: defineCollection({
		loader: file("src/content/users.json"),
		schema: ({ image }) => {
			return z.object({
				id: z.string(),
				logo: image(),
				url: z.url(),
				featured: z.boolean(),
				// Official vector logo; preferred over `logo` when present
				logoSvg: image().optional(),
				// Variant of `logoSvg` for dark mode
				logoSvgDark: image().optional(),
				// Invert a single-colour `logoSvg` in dark mode when no dark variant exists
				logoSvgInvertDark: z.boolean().optional(),
			});
		},
	}),
	team: defineCollection({
		schema: () =>
			z.object({
				id: z.number(),
				type: z.enum(["core", "maintainer"]),
			}),
		loader: file("src/content/team.json"),
	}),
	plugins: defineCollection({
		schema: () =>
			z.object({
				// name of the npm package
				id: z.string(),
				metadata: z.object({
					repository: z.url().optional(),
					website: z.url().optional(),
					description: z.string().max(500),
				}),
			}),
		loader: file("src/content/plugins.yaml"),
	}),
	changelogs: defineCollection({
		loader: changelogsLoader([
			{
				base: "internals/changelog",
				pagefind: false,
				provider: "changeset",
				title: {
					en: "Changelog",
					es: "Registro de cambios",
					ja: "変更履歴",
					"zh-CN": "更新日志",
					"pt-BR": "Alterações",
					uk: "Журнал змін",
					ru: "Журнал изменений",
				},
				changelog:
					"https://raw.githubusercontent.com/biomejs/biome/refs/heads/main/packages/%40biomejs/biome/CHANGELOG.md",
			},
		]),
	}),
	i18n: defineCollection({
		loader: i18nLoader(),
		schema: i18nSchema({
			extend: z.object({
				"title.docs": z.string().optional(),
				"title.enterprise": z.string().optional(),
				"title.playground": z.string().optional(),
				"title.blog": z.string().optional(),
				"users.featured.title": z.string().optional(),
				"users.featured.description": z.string().optional(),
				"users.title": z.string().optional(),
				"users.description": z.string().optional(),
				"home.video.label": z.string().optional(),
				"home.video.play": z.string().optional(),
				"home.video.pause": z.string().optional(),
				"home.video.fullscreen": z.string().optional(),
				"home.sponsors.description": z.string().optional(),
				"home.sponsors.cta": z.string().optional(),
				"home.sponsors.platinum": z.string().optional(),
				"home.sponsors.gold": z.string().optional(),
				"home.sponsors.hostedBy": z.string().optional(),
			}),
		}),
	}),
};
