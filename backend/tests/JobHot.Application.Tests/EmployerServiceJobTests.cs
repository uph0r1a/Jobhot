using JobHot.Application.Abstractions;
using JobHot.Application.Common;
using JobHot.Application.Employer;
using JobHot.Domain;

namespace JobHot.Application.Tests;

/// <summary>MIG-03: structured salary on a posting, and which application statuses an employer may set (NEW-114a).</summary>
public sealed class EmployerServiceJobTests
{
    private readonly CapturingEmployers _employers = new();
    private readonly EmployerService _service;

    public EmployerServiceJobTests()
    {
        _service = new EmployerService(_employers, new FakeUsers(), new MemoryStorage(), new FakeClock(new DateTimeOffset(2026, 6, 1, 0, 0, 0, TimeSpan.Zero)));
    }

    private static JobCommand Command(string? salary = null, long? min = null, long? max = null, string? currency = null, bool negotiable = false) =>
        new("Dev", "Mô tả", null, null, null, salary, "Hà Nội", "Toàn thời gian", "Junior", null, null, null, null, "2026-12-31", min, max, currency, negotiable);

    // SEC-11: the company website is shown as a link, so only http(s) addresses are stored.
    [Theory]
    [InlineData("javascript:alert(1)")]
    [InlineData("JaVaScRiPt:alert(1)")]
    [InlineData("data:text/html,<script>alert(1)</script>")]
    [InlineData("vbscript:msgbox(1)")]
    [InlineData("//evil.example")]
    [InlineData("example.com")]
    public async Task A_company_website_that_is_not_http_or_https_is_refused(string website)
    {
        var result = await _service.UpdateCompanyAsync(5, new UpdateCompanyCommand("Công ty A", null, null, null, website, null, null, null), CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal("company.invalid_website", result.Error.Code);
    }

    [Theory]
    [InlineData("https://example.com/about")]
    [InlineData("http://example.com")]
    public async Task A_company_website_with_http_or_https_is_accepted(string website)
    {
        var result = await _service.UpdateCompanyAsync(5, new UpdateCompanyCommand("Công ty A", null, null, null, website, null, null, null), CancellationToken.None);

        Assert.True(result.IsSuccess);
    }

    [Fact]
    public async Task Numbers_without_text_produce_the_display_text()
    {
        var result = await _service.CreateJobAsync(5, Command(min: 15_000_000, max: 20_000_000), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal("15-20 triệu", _employers.Created!.Fields.Salary);
        Assert.Equal(15_000_000L, _employers.Created.Fields.SalaryMin);
        Assert.Equal(20_000_000L, _employers.Created.Fields.SalaryMax);
        Assert.Equal("VND", _employers.Created.Fields.SalaryCurrency);
    }

    [Fact]
    public async Task Text_without_numbers_is_read_into_numbers()
    {
        var result = await _service.CreateJobAsync(5, Command(salary: "$1,000 - $2,000"), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal("$1,000 - $2,000", _employers.Created!.Fields.Salary);
        Assert.Equal(1000L, _employers.Created.Fields.SalaryMin);
        Assert.Equal("USD", _employers.Created.Fields.SalaryCurrency);
    }

    [Fact]
    public async Task Text_that_is_not_understood_is_kept_as_typed_with_no_numbers()
    {
        var result = await _service.CreateJobAsync(5, Command(salary: "Cạnh tranh"), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal("Cạnh tranh", _employers.Created!.Fields.Salary);
        Assert.Null(_employers.Created.Fields.SalaryMin);
        Assert.False(_employers.Created.Fields.SalaryNegotiable);
    }

    [Fact]
    public async Task Negotiable_is_stored_as_a_flag_with_its_text()
    {
        var result = await _service.CreateJobAsync(5, Command(negotiable: true), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal("Thoả thuận", _employers.Created!.Fields.Salary);
        Assert.True(_employers.Created.Fields.SalaryNegotiable);
    }

    [Theory]
    [InlineData(20L, 10L, null, false, "job.invalid_salary_range")]
    [InlineData(-1L, null, null, false, "job.invalid_salary")]
    [InlineData(1L, 200_000_000_000L, null, false, "job.invalid_salary")]
    [InlineData(10L, 20L, "EUR", false, "job.invalid_salary_currency")]
    [InlineData(10L, 20L, null, true, "job.salary_conflict")]
    public async Task Impossible_salaries_are_rejected_with_a_stable_code(long? min, long? max, string? currency, bool negotiable, string code)
    {
        var result = await _service.CreateJobAsync(5, Command(min: min, max: max, currency: currency, negotiable: negotiable), CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal(ErrorKind.Validation, result.Error.Kind);
        Assert.Equal(code, result.Error.Code);
        Assert.Null(_employers.Created);
    }

    [Theory]
    [InlineData("reviewing")]
    [InlineData("shortlisted")]
    [InlineData("interview")]
    [InlineData("hired")]
    [InlineData("rejected")]
    public async Task An_employer_can_move_an_application_through_the_pipeline(string status)
    {
        var result = await _service.SetApplicationStatusAsync(5, 1, status, CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(DbEnum.ParseApplicationStatus(status), _employers.LastStatus);
    }

    [Theory]
    [InlineData("withdrawn")]
    [InlineData("bogus")]
    [InlineData(null)]
    public async Task Only_the_candidate_can_withdraw_and_unknown_statuses_are_refused(string? status)
    {
        var result = await _service.SetApplicationStatusAsync(5, 1, status, CancellationToken.None);

        Assert.False(result.IsSuccess);
        Assert.Equal("application.invalid_status", result.Error.Code);
        Assert.Null(_employers.LastStatus);
    }

    [Fact]
    public void Every_status_round_trips_through_its_database_string()
    {
        foreach (var status in Enum.GetValues<ApplicationStatus>())
        {
            Assert.Equal(status, DbEnum.ParseApplicationStatus(status.ToDb()));
        }
    }

    private sealed class CapturingEmployers : IEmployerRepository
    {
        public NewJob? Created { get; private set; }

        public ApplicationStatus? LastStatus { get; private set; }

        public Task<EmployerCompany?> GetCompanyAsync(int employerId, CancellationToken ct) =>
            Task.FromResult<EmployerCompany?>(new EmployerCompany("Nguyễn Văn A", "a@x.vn", "Công ty A", "IT", null, null, null, null, null));

        public Task<bool> UpdateCompanyAsync(int employerId, CompanyUpdate update, CancellationToken ct) => Task.FromResult(true);

        public Task<PagedResult<EmployerJobSummary>> ListJobsAsync(int employerId, JobStatus? status, int page, int pageSize, CancellationToken ct) =>
            Task.FromResult(new PagedResult<EmployerJobSummary>([], 0));

        public Task<Job?> FindOwnedJobAsync(int employerId, int jobId, CancellationToken ct) =>
            Task.FromResult<Job?>(Created is null ? null : new Job(
                jobId, employerId, null, Created.Fields.Title, Created.Company, null, Created.Fields.Location, Created.Fields.WorkType, Created.Fields.Level,
                Created.Fields.Salary, Created.Fields.Description, null, null, null, null, null, null, null, null, null, null, null, 0, Created.Fields.Deadline,
                JobStatus.Pending, null, null, null, Created.Fields.SalaryMin, Created.Fields.SalaryMax, Created.Fields.SalaryCurrency, Created.Fields.SalaryNegotiable));

        public Task<int> CreateJobAsync(int employerId, NewJob job, CancellationToken ct)
        {
            Created = job;
            return Task.FromResult(1);
        }

        public Task<bool> UpdateJobAsync(int employerId, int jobId, JobFields fields, CancellationToken ct) => Task.FromResult(true);

        public Task<bool> SetJobStatusAsync(int employerId, int jobId, JobStatus status, CancellationToken ct) => Task.FromResult(true);

        public Task<DeleteJobOutcome> DeleteJobWithoutApplicationsAsync(int employerId, int jobId, CancellationToken ct) => Task.FromResult(DeleteJobOutcome.Deleted);

        public Task<bool> CategoryExistsAsync(int categoryId, CancellationToken ct) => Task.FromResult(true);

        public Task<PagedResult<Applicant>> ListApplicantsAsync(int employerId, int? jobId, ApplicationStatus? status, int page, int pageSize, CancellationToken ct) =>
            Task.FromResult(new PagedResult<Applicant>([], 0));

        public Task<bool> UpdateApplicationStatusAsync(int employerId, int applicationId, ApplicationStatus status, CancellationToken ct)
        {
            LastStatus = status;
            return Task.FromResult(true);
        }

        public Task<ApplicationCv?> FindApplicantCvAsync(int employerId, int applicationId, CancellationToken ct) => Task.FromResult<ApplicationCv?>(null);

        public Task<EmployerSummary> GetSummaryAsync(int employerId, CancellationToken ct) => Task.FromResult(new EmployerSummary(0, 0, 0, 0, 0, 0));
    }
}
