# Kullanım rehberi (Git Group Sync)

Bu rehber, uygulamayı sıfırdan çalıştırmak ve güvenli token kullanımına dikkat etmek için özet akış içerir. Derleme adımları için [`DEVELOPMENT.md`](DEVELOPMENT.md) dosyasına bakın.

## 1. İlk başlatma

1. Terminalde projeyi açın: `pnpm tauri dev`.
2. **Ayarlar** sekmesine gidin.
3. **Sağlayıcı**: GitLab veya GitHub seçin.
4. **Yerel kök klasör**: Tüm projeler bu dizinin altına klonlanır / güncellenir.
5. **Grup / organizasyon**:  
   - **GitLab:** ör. `acme/backend` tam grup yolu.  
   - **GitHub:** organizasyon slug’ı (ör. `acme`).
6. Şifreleri **işletim sistemi anahtarlığına** yazmak için **GitHub PAT** veya **GitLab token** alanına yapıştırıp Kaydet seçin.

> Token `.env` veya projede tutulmaz; yalnızca güvenilen anahtarlıkta saklanır (platforma bağlı olarak Keychain vb.).

### GitLab self-hosted

**GitLab base URL** alanına kurumsal adresi yazın, örneğin `https://gitlab.sirketim.com`.

### GitHub Enterprise

**GitHub API base** için Octokit gereksinimi geçerlidir — genelde tam API kök adresi olarak `https://<host>/api/v3` kullanılır. Kuruluş yapılandırmanıza göre doğrulayın.

## 2. Senkron sekmesi

1. Repo listesi, seçilen grup/org için yüklendiğinden emin olun.
2. Checkbox ile depolar seçin.
3. **Seçilenleri senkronize et** ile klon/`--ff-only` pull çalıştırılır (paralellik `Paralellik` alanından sınırlı).
4. **Dala geç (toplu)**: Yerel klasörde `git checkout <dal>` paralel olarak çalışır. Klasör adları senkron ile aynı kural kullanılacak şekilde üretilir (bkz. `src/lib/pathUtils.ts` ile Rust içinde senk uzlaşması).

## 3. Pipeline görünümü

Bir depo seçin; son çalıştırmalar tabloda listelenir ve yerel SQLite önbelleğe yazılır (aynı seçim yeniden yüklendiğinde hızlı açılış).

## 4. Analitik sekmesi

- **Başlangıç / bitiş** tarihleri seçin (UTC’ye yakın ISO aralığı).
- Opsiyonel: kullanıcı listesi ile commit özeti filtresi (`login` veya GitLab için e‑posta görünümü dahil anahtarlara göre küçük/büyük duyarsız eşleşme).
- **Analize et**, repository API’leri üzerinden toplamları hesaplar. Büyük kuruluşlarda oran limitine takılmamak için sorgular parçalı yapılmalıdır (ileriki sürümde iyileştirilebilir).

Merge/MR özeti ilk N depo için örneklem halindedir (`AnalyticsPage` içinde).

## 5. Ortamlar sekmesi

- Yerel olarak `geliştirme / önüretim / üretim` dal adları eşlemesi saklanır.
- **Workflow tetikleme** yazma gerektiren token gerektirir (GitLab pipeline oluşturma / GitHub `workflow_dispatch`).
- **Target repository**: listeden seçin; seçim yapılmazsa ilk sıradaki kullanılacaktır (sade prototip davranışı — üretimde her zaman seçin).

## Haklar ve sınırlar

- Büyük grafik yapıların tam GitOps doğrulaması her ekosistemde mümkün değildir; bu araç yaygın REST tabanlı metrikleri toplamaya odaklıdır.
