using JobHot.Application.Abstractions;

namespace JobHot.Infrastructure.Persistence;

internal sealed class EfFeedbackRepository(JobHotDbContext db) : IFeedbackRepository
{
    public async Task AddContactMessageAsync(NewContactMessage message, CancellationToken ct)
    {
        db.ContactMessages.Add(new ContactMessageEntity { Name = message.Name, Email = message.Email, Message = message.Message, Ip = message.Ip });
        await db.SaveChangesAsync(ct);
    }

    public async Task AddRatingAsync(NewRating rating, CancellationToken ct)
    {
        db.SiteRatings.Add(new SiteRatingEntity { Rating = rating.Rating, Comment = rating.Comment, Ip = rating.Ip });
        await db.SaveChangesAsync(ct);
    }
}
