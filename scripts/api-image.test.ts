// DEP-01: static checks of the API image's recipe (backend/Dockerfile). They cannot build it (CI's `api-image` job does, with scripts/smoke-api-image.sh); they
// stop the mistakes a build would only reveal late or never: a new project the Dockerfile does not restore, a framework bump that leaves the image behind,
// a floating tag, root, a baked-in secret, the SDK left in the runtime image.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const dockerfile = read('backend/Dockerfile');
const lines = dockerfile
    .replace(/\\\r?\n\s*/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
const firstFrom = lines.findIndex((line) => /^FROM/i.test(line));
const stages: any[] = [];
for (const line of lines.slice(firstFrom)) {
    const from = /^FROM\s+(\S+)(?:\s+AS\s+(\S+))?/i.exec(line);
    if (from) stages.push({ image: from[1], name: from[2], lines: [] });
    else stages.at(-1).lines.push(line);
}
const [build, runtime] = stages;
const globalArgs = Object.fromEntries(
    lines
        .slice(0, firstFrom)
        .map((line) => /^ARG\s+(\w+)=(\S+)/i.exec(line))
        .filter(Boolean)
        .map((match) => [match![1], match![2]]),
);
const version = (text: string) => text.split('.').map(Number);

describe('the API image recipe (DEP-01)', () => {
    it('is multi-stage: SDK build, then the ASP.NET runtime', () => {
        expect(stages).toHaveLength(2);
        expect(build.name).toBe('build');
        expect(build.image).toBe('mcr.microsoft.com/dotnet/sdk:${DOTNET_SDK_TAG}');
        expect(runtime.image).toBe('mcr.microsoft.com/dotnet/aspnet:${DOTNET_RUNTIME_TAG}');
    });

    it('pins both base images to exact versions, never to a moving tag', () => {
        expect(globalArgs.DOTNET_SDK_TAG).toMatch(/^\d+\.\d+\.\d+$/);
        expect(globalArgs.DOTNET_RUNTIME_TAG).toMatch(/^\d+\.\d+\.\d+-alpine\d+\.\d+$/);
        expect(dockerfile).not.toMatch(/:latest\b/);
    });

    it('uses the same .NET as the repository: the SDK satisfies global.json and the runtime matches the target framework', () => {
        const globalJson = JSON.parse(read('backend/global.json')).sdk.version;
        const [gMajor, gMinor, gPatch] = version(globalJson);
        const [sMajor, sMinor, sPatch] = version(globalArgs.DOTNET_SDK_TAG);
        expect([sMajor, sMinor]).toEqual([gMajor, gMinor]);
        expect(sPatch).toBeGreaterThanOrEqual(gPatch);
        const framework = /<TargetFramework>net(\d+\.\d+)<\/TargetFramework>/.exec(read('backend/Directory.Build.props'))![1];
        expect(globalArgs.DOTNET_RUNTIME_TAG.startsWith(`${framework}.`)).toBe(true);
    });

    it('restores before it copies the source (so the NuGet layer is cached), then publishes without an apphost', () => {
        const text = build.lines.join('\n');
        expect(text.indexOf('dotnet restore')).toBeGreaterThan(-1);
        expect(text.indexOf('dotnet restore')).toBeLessThan(text.indexOf('COPY src ./src'));
        expect(text).toMatch(/dotnet publish src\/JobHot\.Api\/JobHot\.Api\.csproj -c Release --no-restore -o \/out \/p:UseAppHost=false/);
    });

    it('copies every project the API depends on before restoring, and only paths that exist', () => {
        const copies = build.lines.filter((line: any) => /^COPY/i.test(line) && !/--from=/i.test(line)).map((line: any) => line.split(/\s+/).slice(1));
        const copiedSources = copies.flatMap((parts: any) => parts.slice(0, -1));
        for (const source of copiedSources) expect(existsSync(resolve(root, 'backend', source)), source).toBe(true);

        const normalise = (project: string | undefined, reference: string | undefined) => resolve('/', dirname(project!), reference!.replace(/\\/g, '/')).slice(1);
        const queue = ['src/JobHot.Api/JobHot.Api.csproj'];
        const needed = new Set();
        while (queue.length > 0) {
            const project = queue.pop();
            if (needed.has(project)) continue;
            needed.add(project);
            for (const match of read(`backend/${project}`).matchAll(/<ProjectReference Include="([^"]+)"/g)) queue.push(normalise(project, match[1]));
        }
        expect(needed.size).toBeGreaterThanOrEqual(4);
        for (const project of needed) expect(copiedSources, `${project} is referenced by the API but not copied before the restore`).toContain(project);
        for (const file of ['global.json', 'Directory.Build.props', 'Directory.Packages.props']) expect(copiedSources).toContain(file);
    });

    it('runs as a non-root user', () => {
        const user = runtime.lines.filter((line: any) => /^USER/i.test(line)).at(-1);
        expect(user).toBeDefined();
        expect(user).toMatch(/^USER\s+(\$APP_UID|[1-9]\d*)$/i);
    });

    it('listens on 8080 and has a HEALTHCHECK on /health/ready on that port', () => {
        expect(runtime.lines.join('\n')).toContain('ASPNETCORE_URLS=http://+:8080');
        const health = runtime.lines.find((line: any) => /^HEALTHCHECK/i.test(line));
        expect(health).toMatch(/--start-period=/);
        expect(health).toContain('http://127.0.0.1:8080/health/ready');
        expect(read('backend/src/JobHot.Api/Program.cs')).toContain('app.MapHealthChecks("/health/ready"');
    });

    it('starts the published app directly, in exec form', () => {
        expect(runtime.lines.at(-1)).toBe('ENTRYPOINT ["dotnet", "JobHot.Api.dll"]');
    });

    it('bakes in no secret and no environment-specific value, and takes no build argument but the two tags', () => {
        const args = lines.filter((line) => /^ARG/i.test(line)).map((line) => /^ARG\s+(\w+)/i.exec(line)![1]);
        expect(new Set(args)).toEqual(new Set(['DOTNET_SDK_TAG', 'DOTNET_RUNTIME_TAG']));
        const env = lines.filter((line) => /^ENV/i.test(line)).join(' ');
        expect(env).not.toMatch(/password|secret|hashkey|connectionstrings|token|keyspath|smtp/i);
        expect(lines.join('\n')).not.toMatch(/Password=|HashKey/);
    });

    it('keeps Unicode normalisation working: globalization stays on and ICU is installed', () => {
        const text = runtime.lines.join('\n');
        expect(text).toContain('DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=false');
        expect(text).toMatch(/apk add --no-cache[^&]*\bicu-libs\b/);
    });

    it('ships only the publish output and has a writable key ring directory for the app user', () => {
        expect(runtime.lines.filter((line: any) => /^COPY/i.test(line))).toEqual(['COPY --from=build /out ./']);
        expect(runtime.lines.join('\n')).not.toMatch(/dotnet (restore|publish|build)|sdk/i);
        expect(runtime.lines.join('\n')).toMatch(/mkdir -p \/var\/lib\/jobhot\/keys[^&]*&&\s*chown "\$APP_UID" \/var\/lib\/jobhot\/keys/);
    });
});

describe('backend/.dockerignore', () => {
    const entries = read('backend/.dockerignore')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'));

    it('keeps build output, user secrets and env files out of the context', () => {
        for (const entry of ['**/bin', '**/obj', '**/secrets.json', '.env', '.env.*', 'tests']) expect(entries, entry).toContain(entry);
    });

    it('does not drop anything the build copies', () => {
        for (const needed of ['src', 'global.json', 'Directory.Build.props', 'Directory.Packages.props']) expect(entries, needed).not.toContain(needed);
    });
});
