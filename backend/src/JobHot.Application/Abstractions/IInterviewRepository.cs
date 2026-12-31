using JobHot.Domain;

namespace JobHot.Application.Abstractions;

/// <summary>An application the caller is a party to, with the hiring account's current proposal if there is one.</summary>
public record InterviewContext(int EmployerId, bool IsEmployer, ApplicationStatus Status, string Title, string Company, Interview? Interview, bool PostingRemoved = false);

/// <summary>Status is "proposed", "confirmed" or "declined". StartsAtUtc is UTC.</summary>
public record Interview(DateTime StartsAtUtc, string TimeZone, int DurationMinutes, string Details, string Status, int Revision);

public interface IInterviewRepository
{
    /// <summary>Null unless the user is the applicant or the hiring account of the application. A deleted posting is still found, flagged (NEW-236).</summary>
    Task<InterviewContext?> FindAsync(int userId, int applicationId, CancellationToken ct);

    /// <summary>Writes only if the stored revision is still <paramref name="expectedRevision"/> (0 = no row for this employer).</summary>
    Task<bool> SaveAsync(int applicationId, int employerId, Interview interview, int expectedRevision, CancellationToken ct);
}
