using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Domain;

namespace JobHot.Application.Notifications;

/// <summary>The stored kinds. The web page words each one (src/lib/notifications.ts), so only facts are stored, never sentences.</summary>
public static class NotificationKinds
{
    public const string Welcome = "welcome";
    public const string ApplicationReceived = "application.received";
    public const string ApplicationNew = "application.new";
    public const string ApplicationStatus = "application.status";
    public const string JobApproved = "job.approved";
    public const string JobRejected = "job.rejected";
    public const string JobClosed = "job.closed";
}

/// <summary><paramref name="Subject"/> is usually a job title, <paramref name="Detail"/> a company, status or reason, <paramref name="RefId"/> an application or job.</summary>
public sealed record NewNotification(int UserId, string Kind, string? Subject, string? Detail, int? RefId, DateTime CreatedAt);

public sealed record Notification(int Id, string Kind, string? Subject, string? Detail, int? RefId, DateTime CreatedAt, bool Read);

public sealed record NotificationPage(IReadOnlyList<Notification> Items, int Total, int Unread);

/// <summary>Who to tell about an application. <paramref name="EmployerId"/> is null when the posting has no live owner.</summary>
public sealed record ApplicationNotice(int ApplicationId, int ApplicantId, string ApplicantEmail, string JobTitle, string Company, int? EmployerId);

public sealed record JobNotice(int OwnerId, string Title);

/// <summary>
/// The methods the triggers use (the three lookups and <see cref="AddAsync"/>) run after the real change is already saved, so an implementation
/// must log a failure and carry on instead of throwing: a lost notification must never turn a saved change into an error.
/// </summary>
public interface INotificationRepository
{
    Task AddAsync(IReadOnlyList<NewNotification> notifications);
    Task<ApplicationNotice?> FindApplicationAsync(int userId, int jobId);
    Task<int?> FindApplicantIdAsync(int applicationId);
    Task<string?> FindJobTitleAsync(int applicationId);
    Task<JobNotice?> FindJobAsync(int jobId);

    /// <summary>
    /// NEW-31: the applications of a closed or deleted posting that are still waiting for an answer (not hired, rejected or withdrawn) and whose
    /// person has not been told yet. Empty while the posting is open. <see cref="ApplicationNotice.EmployerId"/> is not used here.
    /// </summary>
    Task<IReadOnlyList<ApplicationNotice>> FindUntoldOfClosedJobAsync(int jobId);

    /// <summary>The employer's postings that are not yet closed or rejected: the ones removing the account closes.</summary>
    Task<IReadOnlyList<int>> FindLiveJobIdsAsync(int employerUserId);

    /// <summary>The person's own, newest first.</summary>
    Task<NotificationPage> ListAsync(int userId, int page, int pageSize, CancellationToken ct);

    /// <summary>Only the person's own rows change. <c>null</c> ids = all of them.</summary>
    Task MarkReadAsync(int userId, IReadOnlyList<int>? ids, DateTime now, CancellationToken ct);

    /// <summary>Marks the status notifications of these applications (the person's own) as read.</summary>
    Task MarkStatusReadAsync(int userId, IReadOnlyList<int> applicationIds, DateTime now, CancellationToken ct);
}

/// <summary>What the other services call when something a person should hear about has happened.</summary>
public interface INotifier
{
    Task WelcomeAsync(int userId);
    Task ApplicationReceivedAsync(int userId, int jobId);
    Task ApplicationStatusAsync(int applicationId, ApplicationStatus status);
    Task JobApprovedAsync(int jobId);
    Task JobRejectedAsync(int jobId, string reason);
    Task ApplicationsSeenAsync(int userId, IReadOnlyList<int> applicationIds);

    /// <summary>Tells the waiting applicants of a posting that it closed. Safe to call again, and on a posting that is still open.</summary>
    Task JobClosedAsync(int jobId);

    /// <summary>Ask before removing an employer, then call <see cref="JobClosedAsync"/> for each once the account is gone.</summary>
    Task<IReadOnlyList<int>> LiveJobsOfAsync(int employerUserId);
}

/// <summary>FEAT-16: the in-app notification centre.</summary>
public sealed class NotificationService(INotificationRepository repository, IEmailSender email, TimeProvider clock) : INotifier
{
    public const int MaxSubject = 255;
    public const int MaxDetail = 500;

    private DateTime Now => clock.GetUtcNow().UtcDateTime;

    public Task<NotificationPage> ListAsync(int userId, int? page, int? pageSize, CancellationToken ct) =>
        repository.ListAsync(userId, Paging.Page(page), Paging.Size(pageSize), ct);

    /// <summary><c>null</c> marks everything; an empty list marks nothing.</summary>
    public Task MarkReadAsync(int userId, IReadOnlyList<int>? ids, CancellationToken ct) =>
        ids is { Count: 0 } ? Task.CompletedTask : repository.MarkReadAsync(userId, ids?.Take(Paging.MaxPageSize).ToList(), Now, ct);

    public Task WelcomeAsync(int userId) => Add(userId, NotificationKinds.Welcome, null, null, null);

    public async Task ApplicationReceivedAsync(int userId, int jobId)
    {
        if (await repository.FindApplicationAsync(userId, jobId) is not { } found) return;

        var rows = new List<NewNotification> { Row(found.ApplicantId, NotificationKinds.ApplicationReceived, found.JobTitle, found.Company, found.ApplicationId) };
        if (found.EmployerId is { } employerId) rows.Add(Row(employerId, NotificationKinds.ApplicationNew, found.JobTitle, null, found.ApplicationId));
        await repository.AddAsync(rows);

        // The request is over as far as the applicant is concerned, so the mail does not follow its cancellation.
        await email.SendApplicationReceivedAsync(found.ApplicantEmail, found.JobTitle, found.Company, CancellationToken.None);
    }

    public async Task ApplicationStatusAsync(int applicationId, ApplicationStatus status)
    {
        if (await repository.FindApplicantIdAsync(applicationId) is not { } applicantId) return;
        await Add(applicantId, NotificationKinds.ApplicationStatus, await repository.FindJobTitleAsync(applicationId), status.ToDb(), applicationId);
    }

    public Task JobApprovedAsync(int jobId) => JobDecided(jobId, NotificationKinds.JobApproved, null);

    public Task JobRejectedAsync(int jobId, string reason) => JobDecided(jobId, NotificationKinds.JobRejected, reason);

    public Task ApplicationsSeenAsync(int userId, IReadOnlyList<int> applicationIds) =>
        repository.MarkStatusReadAsync(userId, applicationIds, Now, CancellationToken.None);

    public async Task JobClosedAsync(int jobId)
    {
        var waiting = await repository.FindUntoldOfClosedJobAsync(jobId);
        if (waiting.Count > 0)
            await repository.AddAsync(waiting.Select(a => Row(a.ApplicantId, NotificationKinds.JobClosed, a.JobTitle, a.Company, a.ApplicationId)).ToList());
    }

    public Task<IReadOnlyList<int>> LiveJobsOfAsync(int employerUserId) => repository.FindLiveJobIdsAsync(employerUserId);

    private async Task JobDecided(int jobId, string kind, string? reason)
    {
        if (await repository.FindJobAsync(jobId) is { } job) await Add(job.OwnerId, kind, job.Title, reason, jobId);
    }

    private Task Add(int userId, string kind, string? subject, string? detail, int? refId) =>
        repository.AddAsync([Row(userId, kind, subject, detail, refId)]);

    private NewNotification Row(int userId, string kind, string? subject, string? detail, int? refId) =>
        new(userId, kind, Cut(subject, MaxSubject), Cut(detail, MaxDetail), refId, Now);

    /// <summary>Fits the column without splitting a surrogate pair.</summary>
    private static string? Cut(string? value, int max) =>
        value is null || value.Length <= max ? value : value[..(char.IsHighSurrogate(value[max - 1]) ? max - 1 : max)];
}
