using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using JobHot.Domain;

namespace JobHot.Application.Push;

/// <summary>Sends one status change to every browser of the applicant.</summary>
public sealed class PushSender(IPushRepository subscriptions, PushOptions options, TimeProvider clock)
{
    private const int TtlSeconds = 24 * 60 * 60;

    /// <summary>Returns how many subscriptions failed for a reason other than having gone away.</summary>
    public async Task<int> SendStatusChangeAsync(HttpClient http, int applicationId, ApplicationStatus status, CancellationToken ct)
    {
        if (!options.Enabled || await subscriptions.RecipientsAsync(applicationId, clock.GetUtcNow().UtcDateTime, ct) is not { } to) return 0;

        var payload = JsonSerializer.SerializeToUtf8Bytes(new
        {
            title = to.Language == "en" ? "JobHot: your application was updated" : "JobHot: đơn ứng tuyển có cập nhật",
            body = $"{Short(to.JobTitle)}: {(to.Language == "en" ? English(Label(status)) : Label(status))}",
            url = "/applications",
            tag = $"application-{applicationId}",
        });

        var failed = 0;
        foreach (var subscription in to.Subscriptions)
        {
            if (!PushService.IsPushService(subscription.Endpoint)) continue;
            try
            {
                using var request = new HttpRequestMessage(HttpMethod.Post, subscription.Endpoint) { Content = new ByteArrayContent(WebPush.Encrypt(payload, subscription)) };
                request.Content.Headers.ContentEncoding.Add("aes128gcm");
                request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
                request.Headers.Add("TTL", TtlSeconds.ToString(System.Globalization.CultureInfo.InvariantCulture));
                request.Headers.TryAddWithoutValidation("Authorization", WebPush.Authorization(subscription.Endpoint, options, clock.GetUtcNow()));

                using var response = await http.SendAsync(request, ct);
                if (response.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Gone) await subscriptions.DeleteEndpointAsync(subscription.Endpoint, ct);
                else if (!response.IsSuccessStatusCode) failed++;
            }
            catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !ct.IsCancellationRequested))
            {
                failed++;
            }
        }

        return failed;
    }

    private static string Short(string title) => title.Length <= 120 ? title : title[..(char.IsHighSurrogate(title[119]) ? 119 : 120)] + "…";

    /// <summary>FEAT-24: the English of a <see cref="Label"/>.</summary>
    public static string English(string label) => label switch
    {
        "Đang chờ" => "Pending",
        "Đang xét" => "In review",
        "Phù hợp" => "Shortlisted",
        "Phỏng vấn" => "Interview",
        "Đã tuyển" => "Hired",
        "Từ chối" => "Rejected",
        _ => "Updated",
    };

    // The same words as the applications page (src/components/applications/status.ts).
    public static string Label(ApplicationStatus status) => status switch
    {
        ApplicationStatus.New => "Đang chờ",
        ApplicationStatus.Reviewing => "Đang xét",
        ApplicationStatus.Shortlisted => "Phù hợp",
        ApplicationStatus.Interview => "Phỏng vấn",
        ApplicationStatus.Hired => "Đã tuyển",
        ApplicationStatus.Rejected => "Từ chối",
        _ => "Đã cập nhật",
    };
}
