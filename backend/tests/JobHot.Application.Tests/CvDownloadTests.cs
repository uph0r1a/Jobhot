using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Application.Employer;
using JobHot.Application.Files;
using JobHot.Domain;

namespace JobHot.Application.Tests;

/// <summary>MIG-03 part 2: an employer downloads a CV from file storage.</summary>
public sealed class CvDownloadTests
{
    private readonly MemoryStorage _storage = new();
    private readonly CvEmployers _employers = new();
    private readonly EmployerService _service;

    public CvDownloadTests()
    {
        _service = new EmployerService(_employers, new FakeUsers(), _storage, new FakeClock(new DateTimeOffset(2026, 6, 1, 0, 0, 0, TimeSpan.Zero)));
    }

    [Fact]
    public async Task A_stored_cv_is_served_with_the_type_detected_at_upload()
    {
        _storage.Files["a".PadRight(32, '0')] = Samples.Pdf;
        _employers.Cv = new ApplicationCv("a".PadRight(32, '0'), "application/pdf", "Nguyễn Văn A.pdf");

        var result = await _service.GetCvAsync(2, 10, CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal("application/pdf", result.Value.ContentType);
        Assert.Equal(Samples.Pdf, result.Value.Content);
        Assert.Equal("Nguyễn Văn A.pdf", result.Value.FileName);
    }

    [Fact]
    public async Task A_file_name_with_path_characters_cannot_escape_the_download_header()
    {
        _storage.Files["b".PadRight(32, '0')] = Samples.Pdf;
        _employers.Cv = new ApplicationCv("b".PadRight(32, '0'), "application/pdf", "../../etc/passwd\r\nX-Evil: 1");

        var result = await _service.GetCvAsync(2, 10, CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.True(!result.Value.FileName.Contains('/') && !result.Value.FileName.Contains('\r') && !result.Value.FileName.Contains('\n'), result.Value.FileName);
    }

    [Fact]
    public async Task A_stored_cv_whose_bytes_are_gone_is_not_available_rather_than_an_error()
    {
        _employers.Cv = new ApplicationCv("c".PadRight(32, '0'), "application/pdf", "cv.pdf");

        var result = await _service.GetCvAsync(2, 10, CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal("cv.not_available", result.Error.Code);
    }

    [Fact]
    public async Task No_cv_at_all_and_a_foreign_application_are_different_answers()
    {
        _employers.Cv = new ApplicationCv(null, null, null);
        Assert.Equal("cv.not_available", (await _service.GetCvAsync(2, 10, CancellationToken.None)).Error.Code);

        _employers.Cv = null;
        Assert.Equal(ErrorKind.NotFound, (await _service.GetCvAsync(2, 10, CancellationToken.None)).Error.Kind);
        Assert.NotEqual("cv.not_available", (await _service.GetCvAsync(2, 10, CancellationToken.None)).Error.Code);
    }

    private sealed class CvEmployers : IEmployerRepository
    {
    public Task<bool> SetApplicationNoteAsync(int employerId, int applicationId, string? note, DateTime now, CancellationToken ct) => Task.FromResult(false);
    public Task<ApplicantContact?> FindApplicantContactAsync(int employerId, int applicationId, CancellationToken ct) => Task.FromResult<ApplicantContact?>(null);
    public Task<bool> SetLogoAsync(int employerId, NewStoredFile? file, CancellationToken ct) => Task.FromResult(true);
        public ApplicationCv? Cv { get; set; }

        public Task<ApplicationCv?> FindApplicantCvAsync(int employerId, int applicationId, CancellationToken ct) => Task.FromResult(Cv);

        public Task<EmployerCompany?> GetCompanyAsync(int employerId, CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> UpdateCompanyAsync(int employerId, CompanyUpdate update, CancellationToken ct) => throw new NotSupportedException();

        public Task<PagedResult<EmployerJobSummary>> ListJobsAsync(int employerId, JobStatus? status, int page, int pageSize, CancellationToken ct) => throw new NotSupportedException();

        public Task<Job?> FindOwnedJobAsync(int employerId, int jobId, CancellationToken ct) => throw new NotSupportedException();

        public Task<int> CreateJobAsync(int employerId, NewJob job, CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> UpdateJobAsync(int employerId, int jobId, JobFields fields, CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> SetJobStatusAsync(int employerId, int jobId, JobStatus status, CancellationToken ct, string? screeningFlags = null) => throw new NotSupportedException();

        public Task<DeleteJobOutcome> DeleteJobWithoutApplicationsAsync(int employerId, int jobId, CancellationToken ct) => throw new NotSupportedException();

        public Task<bool> CategoryExistsAsync(int categoryId, CancellationToken ct) => throw new NotSupportedException();

        public Task<PagedResult<Applicant>> ListApplicantsAsync(int employerId, int? jobId, ApplicationStatus? status, int page, int pageSize, CancellationToken ct, string? search = null, ApplicantSort sort = ApplicantSort.Newest) => throw new NotSupportedException();

        public Task<StatusUpdate> UpdateApplicationStatusAsync(int employerId, int applicationId, ApplicationStatus status, CancellationToken ct) => throw new NotSupportedException();

        public Task<EmployerSummary> GetSummaryAsync(int employerId, CancellationToken ct) => throw new NotSupportedException();
    }
}
