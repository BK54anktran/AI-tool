package com.takeda.copilot;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication
@ConfigurationPropertiesScan
public class TakedaCopilotApplication {

    public static void main(String[] args) {
        SpringApplication.run(TakedaCopilotApplication.class, args);
    }
}
