using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Blog.Application.Audit;
using Blog.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Blog.Tests.Http;

/// <summary>The Markdown export through the real API: admin only, audited before the first byte, a folder per language, translation links.</summary>
[Collection(ApiCollection.Name)]
public sealed class ExportHttpTests(ApiFactory api)
{
    private static async Task<(Guid Id, string Slug)> CreateAsync(HttpClient admin, string lang, string slug, string title, string body, Guid? translationOf = null)
    {
        using var response = translationOf is { } original
            ? await admin.SendAsync(ApiFactory.Mutation(HttpMethod.Post, $"/api/admin/posts/{original}/translations", ApiFactory.JsonContent(new { lang })))
            : await admin.SendAsync(ApiFactory.Mutation(
                HttpMethod.Post, "/api/admin/posts", ApiFactory.JsonContent(new { title, slug, summary = "A \"summary\": with colon", body, tags = new[] { "uno", "dos: tres" }, lang })));
        response.EnsureSuccessStatusCode();
        return ((await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid(), slug);
    }

    private static async Task<Dictionary<string, string>> UnzipAsync(HttpResponseMessage response)
    {
        using var archive = new ZipArchive(await response.Content.ReadAsStreamAsync(), ZipArchiveMode.Read);
        var files = new Dictionary<string, string>();
        foreach (var entry in archive.Entries)
        {
            using var reader = new StreamReader(entry.Open(), Encoding.UTF8);
            files[entry.FullName] = await reader.ReadToEndAsync();
        }

        return files;
    }

    [Fact]
    public async Task The_export_is_a_zip_with_a_folder_per_language_front_matter_and_links_to_the_translations()
    {
        var admin = await api.AdminClientAsync();
        var (spanishId, _) = await CreateAsync(admin, "es", "export-hola", "Hola: mundo \"ñ\"", "Cuerpo con **negrita**\n\n## Título\n");
        using (var translation = await admin.SendAsync(ApiFactory.Mutation(HttpMethod.Post, $"/api/admin/posts/{spanishId}/translations", ApiFactory.JsonContent(new { lang = "en" }))))
        {
            translation.EnsureSuccessStatusCode();
        }

        using var response = await admin.GetAsync("/api/admin/exports/posts");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/zip", response.Content.Headers.ContentType?.MediaType);
        Assert.Matches(@"^blog-posts-\d{4}-\d{2}-\d{2}\.zip$", response.Content.Headers.ContentDisposition?.FileName?.Trim('"'));
        var files = await UnzipAsync(response);

        var spanish = files["es/export-hola.md"];
        Assert.StartsWith("---\n", spanish, StringComparison.Ordinal);
        Assert.Contains("title: \"Hola: mundo \\\"ñ\\\"\"", spanish, StringComparison.Ordinal);
        Assert.Contains("lang: es", spanish, StringComparison.Ordinal);
        Assert.Contains("status: draft", spanish, StringComparison.Ordinal);
        Assert.Contains("tags: [\"uno\", \"dos: tres\"]", spanish, StringComparison.Ordinal);
        Assert.Contains("  - lang: en\n    slug: \"export-hola\"\n    file: \"../en/export-hola.md\"", spanish, StringComparison.Ordinal);
        Assert.EndsWith("\n---\n\nCuerpo con **negrita**\n\n## Título\n", spanish, StringComparison.Ordinal);

        var english = files["en/export-hola.md"];
        Assert.Contains("lang: en", english, StringComparison.Ordinal);
        Assert.Contains("file: \"../es/export-hola.md\"", english, StringComparison.Ordinal);
        Assert.Equal(
            spanish.Split('\n').Single(line => line.StartsWith("translationGroup:", StringComparison.Ordinal)),
            english.Split('\n').Single(line => line.StartsWith("translationGroup:", StringComparison.Ordinal)));
    }

    [Fact]
    public async Task A_post_without_a_translation_says_so_and_published_posts_say_when()
    {
        var admin = await api.AdminClientAsync();
        var (id, _) = await CreateAsync(admin, "es", "export-solo", "Solo", "Texto");
        using (var published = await admin.SendAsync(ApiFactory.Mutation(HttpMethod.Post, $"/api/admin/posts/{id}/publish")))
        {
            published.EnsureSuccessStatusCode();
        }

        using var response = await admin.GetAsync("/api/admin/exports/posts");

        var solo = (await UnzipAsync(response))["es/export-solo.md"];
        Assert.Contains("translations: []", solo, StringComparison.Ordinal);
        Assert.Contains("status: published", solo, StringComparison.Ordinal);
        Assert.Contains("published: \"", solo, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Every_download_is_audited_and_an_anonymous_one_is_refused_and_leaves_no_line()
    {
        var admin = await api.AdminClientAsync();
        await using var scope = api.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<BlogDbContext>();
        var before = await db.AuditEntries.CountAsync(entry => entry.Action == AuditActions.ExportsDownload);

        using var anonymousClient = api.CreateHttpsClient();
        using var anonymous = await anonymousClient.GetAsync("/api/admin/exports/posts");
        using var ok = await admin.GetAsync("/api/admin/exports/posts");

        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        var lines = await db.AuditEntries.AsNoTracking().Where(entry => entry.Action == AuditActions.ExportsDownload).ToListAsync();
        Assert.Equal(before + 1, lines.Count);
        Assert.Equal(AuditActors.Admin, lines[^1].Actor);
        Assert.Equal("posts", lines[^1].Target);
    }

    [Theory]
    [InlineData("con")]
    [InlineData("nul")]
    [InlineData("com1")]
    [InlineData("lpt9")]
    [InlineData("aux")]
    [InlineData("prn")]
    public async Task A_slug_that_is_a_Windows_reserved_name_gets_a_suffix_in_the_zip_and_in_the_translation_links(string slug)
    {
        var admin = await api.AdminClientAsync();
        var (id, _) = await CreateAsync(admin, "es", slug, "Reservado " + slug, "Texto");
        using (var translation = await admin.SendAsync(ApiFactory.Mutation(HttpMethod.Post, $"/api/admin/posts/{id}/translations", ApiFactory.JsonContent(new { lang = "en" }))))
        {
            translation.EnsureSuccessStatusCode();
        }

        using var response = await admin.GetAsync("/api/admin/exports/posts");
        var files = await UnzipAsync(response);

        Assert.DoesNotContain($"es/{slug}.md", files.Keys);
        Assert.DoesNotContain($"en/{slug}.md", files.Keys);
        Assert.Contains($"es/{slug}-.md", files.Keys);
        Assert.Contains($"en/{slug}-.md", files.Keys);
        Assert.Contains($"file: \"../en/{slug}-.md\"", files[$"es/{slug}-.md"], StringComparison.Ordinal);
        Assert.Contains($"slug: \"{slug}\"", files[$"es/{slug}-.md"], StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_name_that_only_starts_like_a_reserved_one_is_left_alone()
    {
        var admin = await api.AdminClientAsync();
        await CreateAsync(admin, "es", "console", "Consola", "Texto");
        await CreateAsync(admin, "es", "com10", "Diez", "Texto");

        using var response = await admin.GetAsync("/api/admin/exports/posts");
        var files = await UnzipAsync(response);

        Assert.Contains("es/console.md", files.Keys);
        Assert.Contains("es/com10.md", files.Keys);
    }
}
