package com.workflowagent.repo;

import com.workflowagent.domain.Credential;
import com.workflowagent.domain.CredentialType;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CredentialRepository extends JpaRepository<Credential, String> {
    List<Credential> findByUserIdOrderByNameAsc(String userId);

    Optional<Credential> findByIdAndUserId(String id, String userId);

    Optional<Credential> findFirstByUserIdAndTypeAndName(String userId, CredentialType type, String name);
}
