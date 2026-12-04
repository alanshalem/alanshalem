using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace Blog.Tests.Http;

/// <summary>
/// The OpenAPI document is generated only while developing: Production never exposes /openapi/v1.json (a 404 like any
/// unknown route); Development serves the full document describing the API surface.
/// </summary>
[Collection(ApiCollection.Name)]
public class OpenApiHttpTests(ApiFactory api)
{
    private const string DocumentUrl = "/openapi/v1.json";

    [Fact]
    public async Task Production_answers_404_for_the_openapi_document()
    {
        using var client = api.CreateClient();

        using var response = await client.GetAsync(DocumentUrl);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Development_serves_the_openapi_document_describing_the_api()
    {
        using var client = api.Development.CreateClient();

        using var response = await client.GetAsync(DocumentUrl);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/json", response.Content.Headers.ContentType?.MediaType);
        var document = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(document.TryGetProperty("openapi", out var version), "the document has an openapi version");
        Assert.StartsWith("3.", version.GetString(), StringComparison.Ordinal);
        // The document describes the API surface, not just the OpenAPI route itself.
        Assert.True(document.TryGetProperty("paths", out var paths), "the document has paths");
        Assert.True(paths.TryGetProperty("/api/health", out _), "the document includes /api/health");
    }
}
