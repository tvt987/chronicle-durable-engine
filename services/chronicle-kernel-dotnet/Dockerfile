FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY ChronicleKernel.sln ./
COPY src/Chronicle.Core/Chronicle.Core.csproj src/Chronicle.Core/
COPY src/Chronicle.Api/Chronicle.Api.csproj src/Chronicle.Api/
RUN dotnet restore src/Chronicle.Api/Chronicle.Api.csproj
COPY src/ src/
RUN dotnet publish src/Chronicle.Api/Chronicle.Api.csproj -c Release -o /app/publish --no-self-contained --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/publish .
ENV ASPNETCORE_URLS=http://+:5090
ENV DOTNET_EnableDiagnostics=0
EXPOSE 5090
USER $APP_UID
HEALTHCHECK --interval=15s --timeout=5s --retries=3 CMD curl -sf http://localhost:5090/health || exit 1
ENTRYPOINT ["dotnet", "Chronicle.Api.dll"]
