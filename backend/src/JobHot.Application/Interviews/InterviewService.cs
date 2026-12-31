using System.Globalization;
using System.Text;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Interviews;

public record ProposeInterview(string? LocalStart, string? TimeZone, int DurationMinutes, string? Details, int Revision);

/// <summary>Open is false once the application has left the interview stage, or the posting was deleted (NEW-236): the proposal is then read-only.</summary>
public record InterviewView(bool Open, Interview? Interview, bool PostingRemoved = false);

/// <summary>NEW-167: an employer proposes a time, the applicant confirms or declines, either can then see it.</summary>
public sealed class InterviewService(IInterviewRepository repository, TimeProvider? clock = null)
{
    private readonly TimeProvider clock = clock ?? TimeProvider.System;

    private static readonly Error NotFound = new(ErrorKind.NotFound, "interview.not_found", "Không tìm thấy lịch phỏng vấn.");
    private static readonly Error Stage = new(ErrorKind.Conflict, "interview.wrong_stage", "Đơn ứng tuyển chưa ở (hoặc đã qua) giai đoạn phỏng vấn.");
    private static readonly Error Stale = new(ErrorKind.Conflict, "interview.changed", "Lịch đã thay đổi. Hãy tải lại rồi thử lại.");

    private static readonly Error Removed = new(ErrorKind.Conflict, "interview.posting_removed", "Tin tuyển dụng đã bị gỡ nên lịch phỏng vấn chỉ còn để xem lại.");

    public async Task<Result<InterviewView>> GetAsync(int userId, int applicationId, CancellationToken ct)
    {
        var found = await repository.FindAsync(userId, applicationId, ct);
        return found is null
            ? Result<InterviewView>.Failure(NotFound)
            : Result<InterviewView>.Success(new InterviewView(found.Status == ApplicationStatus.Interview && !found.PostingRemoved, found.Interview, found.PostingRemoved));
    }

    public async Task<Error?> ProposeAsync(int userId, int applicationId, ProposeInterview input, CancellationToken ct)
    {
        var found = await repository.FindAsync(userId, applicationId, ct);
        if (found is not { IsEmployer: true }) return NotFound;
        if (found.PostingRemoved) return Removed;
        if (found.Status != ApplicationStatus.Interview) return Stage;

        var zoneId = input.TimeZone?.Trim() ?? "";
        if (zoneId.Length is 0 or > 64 || !(zoneId == "UTC" || zoneId.Contains('/')) || !TimeZoneInfo.TryFindSystemTimeZoneById(zoneId, out var zone))
            return Invalid("interview.time_zone", "Múi giờ không hợp lệ.");
        if (!DateTime.TryParseExact(input.LocalStart, "yyyy-MM-dd'T'HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var local))
            return Invalid("interview.time", "Thời gian không hợp lệ.");
        // A clock change makes some wall times not exist, or happen twice; neither names one instant.
        if (zone.IsInvalidTime(local) || zone.IsAmbiguousTime(local))
            return Invalid("interview.time", "Giờ này rơi vào lúc đổi giờ của múi giờ đã chọn. Hãy chọn giờ khác.");

        var utc = TimeZoneInfo.ConvertTimeToUtc(local, zone);
        var now = clock.GetUtcNow().UtcDateTime;
        if (utc <= now || utc > now.AddYears(1)) return Invalid("interview.time", "Hãy chọn thời điểm trong tương lai, trong vòng một năm.");
        if (input.DurationMinutes is < 15 or > 480) return Invalid("interview.duration", "Thời lượng phải từ 15 đến 480 phút.");
        var details = (input.Details ?? "").Trim().Normalize(NormalizationForm.FormC);
        if (details.Length > 1000) return Invalid("interview.details", "Thông tin tham gia tối đa 1000 ký tự.");

        if (input.Revision != (found.Interview?.Revision ?? 0)) return Stale;
        var next = new Interview(utc, zoneId, input.DurationMinutes, details, "proposed", input.Revision + 1);
        return await repository.SaveAsync(applicationId, found.EmployerId, next, input.Revision, ct) ? null : Stale;
    }

    /// <summary>Applicant only. Confirm answers a proposal; decline also withdraws an earlier confirmation.</summary>
    public async Task<Error?> RespondAsync(int userId, int applicationId, int revision, bool accept, CancellationToken ct)
    {
        var found = await repository.FindAsync(userId, applicationId, ct);
        if (found is not { IsEmployer: false, Interview: { } current }) return NotFound;
        if (found.PostingRemoved) return Removed;
        if (found.Status != ApplicationStatus.Interview) return Stage;
        if (current.Revision != revision || current.StartsAtUtc <= clock.GetUtcNow().UtcDateTime ||
            current.Status == "declined" || (accept && current.Status != "proposed")) return Stale;

        var next = current with { Status = accept ? "confirmed" : "declined", Revision = revision + 1 };
        return await repository.SaveAsync(applicationId, found.EmployerId, next, revision, ct) ? null : Stale;
    }

    /// <summary>An iCalendar file for a confirmed interview, for either party.</summary>
    public async Task<Result<byte[]>> CalendarAsync(int userId, int applicationId, CancellationToken ct)
    {
        var found = await repository.FindAsync(userId, applicationId, ct);
        if (found is not { PostingRemoved: false, Status: ApplicationStatus.Interview, Interview: { Status: "confirmed" } item })
            return Result<byte[]>.Failure(NotFound);

        static string Stamp(DateTime value) => value.ToString("yyyyMMdd'T'HHmmss'Z'", CultureInfo.InvariantCulture);
        static string Text(string value) => value.Replace("\\", "\\\\").Replace(";", "\\;").Replace(",", "\\,")
            .Replace("\r\n", "\\n").Replace("\n", "\\n").Replace("\r", "\\n");

        var ics = new StringBuilder();
        foreach (var line in new[]
        {
            "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//JobHot//Interview//VI", "METHOD:PUBLISH", "BEGIN:VEVENT",
            $"UID:interview-{applicationId}@jobhot", $"SEQUENCE:{item.Revision}", $"DTSTAMP:{Stamp(clock.GetUtcNow().UtcDateTime)}",
            $"DTSTART:{Stamp(item.StartsAtUtc)}", $"DTEND:{Stamp(item.StartsAtUtc.AddMinutes(item.DurationMinutes))}",
            $"SUMMARY:{Text($"Phỏng vấn: {found.Title} - {found.Company}")}", $"DESCRIPTION:{Text(item.Details)}",
            "END:VEVENT", "END:VCALENDAR",
        }) Fold(ics, line);
        return Result<byte[]>.Success(Encoding.UTF8.GetBytes(ics.ToString()));
    }

    private static Error Invalid(string code, string message) => new(ErrorKind.Validation, code, message);

    // RFC 5545: lines of at most 75 octets, continued with a space; never split a UTF-8 character.
    private static void Fold(StringBuilder into, string line)
    {
        var octets = 0;
        foreach (var rune in line.EnumerateRunes())
        {
            if (octets + rune.Utf8SequenceLength > 75)
            {
                into.Append("\r\n ");
                octets = 1;
            }
            into.Append(rune.ToString());
            octets += rune.Utf8SequenceLength;
        }
        into.Append("\r\n");
    }
}
