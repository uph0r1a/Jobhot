using System.Reflection;
using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Application.Employer;
using JobHot.Domain;
using Xunit;

namespace JobHot.Application.Tests;

/// <summary>FEAT-02 rules, and the CV of a withdrawn application staying hidden.</summary>
public sealed class ApplicantManagementTests
{
    /// <summary>Only the repository calls these rules make are answered.</summary>
    public class Repo : DispatchProxy
    {
        public ApplicationCv? Cv { get; set; }
        public ApplicantContact? Contact { get; set; }
        public HashSet<int> Changeable { get; } = [];
        public string? Note { get; private set; } = "unset";

        protected override object? Invoke(MethodInfo? method, object?[]? args) => method!.Name switch
        {
            nameof(IEmployerRepository.FindApplicantCvAsync) => Task.FromResult(Cv),
            nameof(IEmployerRepository.FindApplicantContactAsync) => Task.FromResult(Contact),
            nameof(IEmployerRepository.UpdateApplicationStatusAsync) =>
                Task.FromResult(new StatusUpdate(Changeable.Contains((int)args![1]!) ? StatusChange.Changed : StatusChange.NotFound)),
            nameof(IEmployerRepository.SetApplicationNoteAsync) => Save((string?)args![2]),
            _ => throw new NotSupportedException(method.Name),
        };

        private Task<bool> Save(string? note)
        {
            Note = note;
            return Task.FromResult(true);
        }
    }

    private readonly IEmployerRepository _repository = DispatchProxy.Create<IEmployerRepository, Repo>();
    private readonly FakeEmail _mail = new();
    private Repo Fake => (Repo)(object)_repository;
    private EmployerService Service => new(_repository, null!, new MemoryStorage(), TimeProvider.System, email: _mail);

    [Fact]
    public async Task A_withdrawn_applications_cv_is_not_served_even_if_a_key_comes_back()
    {
        Fake.Cv = new ApplicationCv("key", "application/pdf", "cv.pdf", Withdrawn: true);

        var result = await Service.GetCvAsync(5, 1, CancellationToken.None);

        Assert.Equal("cv.withdrawn", result.Error.Code);
    }

    [Theory]
    [InlineData(null, false, "application.unreachable")]
    [InlineData("an@x.vn", true, "application.withdrawn")]
    public async Task No_mail_goes_to_a_withdrawn_or_closed_account(string? address, bool withdrawn, string code)
    {
        Fake.Contact = new ApplicantContact(address, "Kế toán", "ACME", "hr@acme.vn", withdrawn);

        Assert.Equal(code, (await Service.EmailCandidateAsync(5, 1, "Chào", "Nội dung", CancellationToken.None)).Error.Code);
    }

    [Theory]
    [InlineData("Chào\r\nBcc: x@y.vn", "Nội dung")]
    [InlineData("", "Nội dung")]
    [InlineData("Chào", " ")]
    public async Task A_bad_subject_or_empty_message_is_refused(string subject, string message)
    {
        Fake.Contact = new ApplicantContact("an@x.vn", "Kế toán", "ACME", "hr@acme.vn", false);

        Assert.Equal("application.invalid_message", (await Service.EmailCandidateAsync(5, 1, subject, message, CancellationToken.None)).Error.Code);
    }

    [Fact]
    public async Task A_good_message_is_queued_and_a_strangers_application_is_not_found()
    {
        Assert.Equal(ErrorKind.NotFound, (await Service.EmailCandidateAsync(5, 1, "Chào", "Nội dung", CancellationToken.None)).Error.Kind);

        Fake.Contact = new ApplicantContact("an@x.vn", "Kế toán", "ACME", "hr@acme.vn", false);
        Assert.True((await Service.EmailCandidateAsync(5, 1, "Chào", "Dòng 1\nDòng 2", CancellationToken.None)).IsSuccess);
    }

    [Fact]
    public async Task Bulk_change_counts_what_really_changed()
    {
        Fake.Changeable.UnionWith([1, 2]);

        var result = await Service.SetApplicationStatusesAsync(5, [1, 2, 2, 9], "rejected", CancellationToken.None);

        Assert.Equal(new BulkStatusResult(2, 1), result.Value);
        Assert.Equal("application.nothing_changed", (await Service.SetApplicationStatusesAsync(5, [9], "rejected", CancellationToken.None)).Error.Code);
        Assert.Equal("application.invalid_selection", (await Service.SetApplicationStatusesAsync(5, [], "rejected", CancellationToken.None)).Error.Code);
        Assert.False((await Service.SetApplicationStatusesAsync(5, [1], "withdrawn", CancellationToken.None)).IsSuccess);
    }

    [Fact]
    public async Task A_note_is_trimmed_emptied_and_length_checked()
    {
        await Service.SetApplicationNoteAsync(5, 1, "  gọi lại thứ Hai ", CancellationToken.None);
        Assert.Equal("gọi lại thứ Hai", Fake.Note);

        await Service.SetApplicationNoteAsync(5, 1, "   ", CancellationToken.None);
        Assert.Null(Fake.Note);

        Assert.False((await Service.SetApplicationNoteAsync(5, 1, new string('a', 2001), CancellationToken.None)).IsSuccess);
    }
}
