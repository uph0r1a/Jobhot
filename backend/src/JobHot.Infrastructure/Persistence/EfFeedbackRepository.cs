using JobHot.Application.Abstractions;
using JobHot.Domain;
using JobHot.Application.Feedback;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfFeedbackRepository(JobHotDbContext db) : IFeedbackRepository
{
    public async Task AddContactMessageAsync(NewContactMessage message, CancellationToken ct)
    {
        db.ContactMessages.Add(new ContactMessageEntity { Name = message.Name, Email = message.Email, Message = message.Message, Ip = message.Ip });
        await db.SaveChangesAsync(ct);
    }

    public async Task<IReadOnlyList<RatingRow>> ListFeaturedRatingsAsync(int take, CancellationToken ct) =>
        await db.SiteRatings.AsNoTracking()
            .Where(r => r.Published && r.Rating >= 4 && r.Comment != null && r.Comment != "")
            .OrderByDescending(r => r.Id)
            .Take(take)
            .Select(r => new RatingRow(r.Id, r.Rating, r.Comment, r.CreatedAt, r.Published))
            .ToListAsync(ct);

    public async Task<RatingSave> SaveRatingAsync(NewRating rating, DateTime nowUtc, CancellationToken ct)
    {
        if (rating.SubmissionId is null || await BySubmissionAsync(rating.SubmissionId, ct) is not { } stored)
        {
            var row = new SiteRatingEntity { Rating = rating.Rating, Comment = rating.Comment, SubmissionId = rating.SubmissionId, CreatedAt = nowUtc };
            db.SiteRatings.Add(row);
            try
            {
                await db.SaveChangesAsync(ct);
                return RatingSave.Created;
            }
            catch (DbUpdateException) when (rating.SubmissionId is not null)
            {
                // Two copies of one submission arrived together and the unique index let one in: handle this one as the repeat it is.
                db.Entry(row).State = EntityState.Detached;
                if (await BySubmissionAsync(rating.SubmissionId, ct) is not { } winner) throw;
                stored = winner;
            }
        }

        var outcome = RatingPolicy.Repeat(stored.Rating, stored.Comment, stored.CreatedAt, rating.Rating, rating.Comment, nowUtc);
        if (outcome == RatingSave.Replaced)
        {
            // An address stored before NEW-23 does not outlive a replacement.
            (stored.Rating, stored.Comment, stored.Ip, stored.Published) = (rating.Rating, rating.Comment, null, false);
            await db.SaveChangesAsync(ct);
        }

        return outcome;
    }

    private Task<SiteRatingEntity?> BySubmissionAsync(string submissionId, CancellationToken ct)
    {
        return db.SiteRatings.FirstOrDefaultAsync(r => r.SubmissionId == submissionId, ct);
    }
}
