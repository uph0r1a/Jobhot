using JobHot.Application.Seeker;
using Xunit;

namespace JobHot.Application.Tests;

public sealed class SavedListServiceTests
{
    private sealed class Repo : ISavedListRepository
    {
        public readonly List<(int User, SavedList List)> Rows = [];
        public Task<SavedLists> ListAsync(int userId, CancellationToken ct) => Task.FromResult(new SavedLists(Rows.Where(r => r.User == userId).Select(r => r.List).ToList(), 0));
        public Task<int?> CreateAsync(int userId, string name, CancellationToken ct) { Rows.Add((userId, new(Rows.Count + 1, name, 0))); return Task.FromResult<int?>(Rows.Count); }
        public Task<bool> RenameAsync(int userId, int listId, string name, CancellationToken ct) => Task.FromResult(true);
        public Task<bool> DeleteAsync(int userId, int listId, CancellationToken ct) => Task.FromResult(Rows.RemoveAll(r => r.User == userId && r.List.Id == listId) == 1);
        public Task<bool> AssignAsync(int userId, int jobId, int? listId, CancellationToken ct) => Task.FromResult(listId is null || Rows.Any(r => r.User == userId && r.List.Id == listId));
    }

    [Fact]
    public async Task NamesAreTrimmedNormalisedAndUniqueWithoutCase()
    {
        var repo = new Repo();
        var service = new SavedListService(repo);
        Assert.True((await service.CreateAsync(1, "  Để sau  ".Normalize(System.Text.NormalizationForm.FormD), default)).IsSuccess);
        Assert.Equal("Để sau", repo.Rows[0].List.Name);
        Assert.Equal("saved_list.duplicate", (await service.CreateAsync(1, "ĐỂ SAU", default)).Error.Code);
        Assert.Equal("saved_list.name", (await service.CreateAsync(1, "   ", default)).Error.Code);
        Assert.Equal("saved_list.name", (await service.CreateAsync(1, new string('a', 51), default)).Error.Code);
    }

    [Fact]
    public async Task AnotherPersonsListDoesNotExist()
    {
        var repo = new Repo();
        var service = new SavedListService(repo);
        await service.CreateAsync(1, "Ưu tiên", default);
        Assert.Equal(0, (await service.ListAsync(2, default)).Lists.Count);
        Assert.Equal("saved_list.not_found", (await service.RenameAsync(2, 1, "x", default))!.Code);
        Assert.Equal("saved_list.not_found", (await service.DeleteAsync(2, 1, default))!.Code);
        Assert.Equal("saved_list.not_found", (await service.AssignAsync(2, 5, 1, default))!.Code);
        Assert.Null(await service.AssignAsync(1, 5, null, default));
    }

    [Fact]
    public async Task TheNumberOfListsIsCapped()
    {
        var service = new SavedListService(new Repo());
        for (var i = 0; i < SavedListService.MaxLists; i++) await service.CreateAsync(1, $"L{i}", default);
        Assert.Equal("saved_list.limit", (await service.CreateAsync(1, "nữa", default)).Error.Code);
    }
}
